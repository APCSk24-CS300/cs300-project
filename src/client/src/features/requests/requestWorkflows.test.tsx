import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "@/libs/api-client";
import { RecognitionForm } from "./RecognitionForm";
import { StudentRequestActions } from "./StudentRequestActions";
import { ManagerRequestReview } from "./ManagerRequestReview";
import { requestsApi, type RequestDetail, type RequestReceipt, type RequestSchemas } from "./requests-api";

const recordedAt = "2026-12-08T12:00:00Z";
const detail: RequestDetail = {
  request: {requestId:"m-1", status:"pending_review", version:1, type:"external_recognition", submittedAt:recordedAt,
    semesterId:"1", activityId:null, legacyCriterionId:null, subjectLabel:"External workshop", subjectState:"known"},
  description:"First description", subjectDetails:{type:"external_recognition",subject:"External workshop",categoryCode:"community"},
  actions:["edit","withdraw"], blockerCodes:[], prompts:[], revisions:[],
};
const result = {requestId:"m-1",status:"pending_review" as const,version:2,recordedAt,revisionId:"2"};
const receipt: RequestReceipt = {replayed:true,original:result,current:result};

beforeEach(() => { document.cookie = "locale=en; Path=/"; });
afterEach(() => vi.restoreAllMocks());

it("localizes a reviewed Recognition rule while retaining the Handbook identifier", async () => {
  const user=userEvent.setup();
  const rule={policyKey:"hcmus-1028-2020-handbook-v1",ruleKey:"1.6.first-round"};
  const assigned: RequestSchemas["ManagerDetail"]={...detail,request:{...detail.request,status:"under_review",
    student:{id:"student",label:"Fixture student"},requestEtag:'"1"'},
    actions:["approve","reject"],assignmentHistory:[],prompts:[],blockerCodes:[]};
  vi.spyOn(requestsApi,"reviewVersion").mockResolvedValue({view:"open",requestVersion:1});
  vi.spyOn(requestsApi,"open").mockResolvedValue({kind:"detail",detail:assigned,receipt});
  const context=vi.spyOn(requestsApi,"reviewContext").mockResolvedValue({
    view:"review",requestVersion:1,reviewRevisionId:"1",decisionToken:"fixture-token",blockerCodes:[],
    potentialMatches:[],relatedSourceState:"missing",nextCursor:null,
    duplicateReview:{priorResults:[],comparators:"available"},
    policyChoices:[{rule,semesterId:"1",label:"Fallback",display:{
      en:{label:"First round",description:null},vi:{label:"Vòng đầu",description:null},
    }}],
  });
  render(<ManagerRequestReview requestId="m-1"/>);
  await user.click(await screen.findByRole("button",{name:"Open for review"}));
  const approve=await screen.findByRole("option",{name:"Approve scoring"});
  await user.selectOptions(approve.closest("select")!,approve.getAttribute("value")!);
  const choice=await screen.findByRole("option",{name:"First round"});
  const select=choice.closest("select")!;
  await user.selectOptions(select,rule.ruleKey);
  await user.selectOptions(screen.getByLabelText("Language"),"vi");
  expect(within(select).getByRole("option",{name:"Vòng đầu"})).toBeVisible();
  expect(select).toHaveValue(rule.ruleKey);
  expect(context).toHaveBeenCalledTimes(1);
});

it("shows a closed activity appeal window with bilingual submission controls held disabled", async () => {
  vi.spyOn(requestsApi,"appealOptions").mockImplementation(async (type, input) => ({
    type, availability:"closed", blockerCodes:["APPEAL_WINDOW_CLOSED"], nextCursor:null,
    activities:[{activity:{id:"ACT",label:"Fixture activity"},semesterId:"1",
      officialResult:"ineligible",awardState:"missing",eligibilityCode:"APPROVAL_BLOCKED"}],
    ...(input?.activityId ? {semesters:[{id:"1",label:"Fixture term"}]} : {}),
  }));
  const user = userEvent.setup();
  render(<RecognitionForm kind="activity_score_appeal" />);
  await user.selectOptions(await screen.findByRole("combobox",{name:"Choose an activity"}),"ACT");
  expect(await screen.findByText(/Published ineligible result/)).toBeVisible();
  expect(screen.getByText("The appeal window is closed")).toBeVisible();
  expect(screen.getByRole("button",{name:"Review request"})).toBeDisabled();
  await user.selectOptions(screen.getByLabelText("Language"),"vi");
  expect(document.cookie).toContain("locale=vi");
  expect(screen.getByText("Đã đóng thời gian khiếu nại")).toBeVisible();
});

it("retries an owner edit with its original precondition, key and consumed upload handle", async () => {
  const user = userEvent.setup();
  const stage = vi.spyOn(requestsApi,"stage").mockResolvedValue({replayed:false,currentState:"staged",
    original:{handle:"handle-1",uploadState:"staged",file:{fileName:"proof.pdf",mimeType:"application/pdf",sizeBytes:13}}});
  const mutate = vi.spyOn(requestsApi,"mutate")
    .mockRejectedValueOnce(new ApiError({status:0,code:"SERVICE_UNAVAILABLE"})).mockResolvedValueOnce(receipt);
  const reload = vi.fn();
  render(<StudentRequestActions detail={detail} locale="en" reload={reload} />);
  await user.click(screen.getByRole("button",{name:"Edit request"}));
  const dialog = screen.getByRole("dialog");
  await user.upload(within(dialog).getByLabelText("Attached evidence"),new File(["%PDF-1.7"],"proof.pdf",{type:"application/pdf"}));
  await user.click(within(dialog).getByRole("button",{name:"Confirm submission"}));
  await user.click(await within(dialog).findByRole("button",{name:"Try again"}));
  expect(stage).toHaveBeenCalledTimes(1);
  expect(mutate).toHaveBeenCalledTimes(2);
  expect(mutate.mock.calls[0]).toEqual(mutate.mock.calls[1]);
  expect(reload).toHaveBeenCalledOnce();
});

it("requires explicit Manager opening and submits an ordinary rejection while scoring remains blocked", async () => {
  const user = userEvent.setup();
  vi.spyOn(requestsApi,"reviewVersion").mockResolvedValue({view:"open",requestVersion:1});
  const assigned: RequestSchemas["ManagerDetail"] = {...detail, request:{...detail.request,student:{id:"student",label:"Fixture student"},requestEtag:'"1"'},
    assignmentHistory:[],prompts:[],actions:["ask","reject"],blockerCodes:["APPROVAL_BLOCKED"]};
  const open = vi.spyOn(requestsApi,"open").mockResolvedValue({kind:"detail",detail:assigned,
    receipt:{...receipt,original:result,current:result}});
  vi.spyOn(requestsApi,"reviewContext").mockRejectedValue(new ApiError({status:503,code:"SERVICE_UNAVAILABLE"}));
  const action = vi.spyOn(requestsApi,"reviewAction").mockResolvedValue({...receipt,current:{...result,status:"rejected"}});
  render(<ManagerRequestReview requestId="m-1" />);
  const openButton = await screen.findByRole("button",{name:"Open for review"});
  expect(open).not.toHaveBeenCalled();
  await user.click(openButton);
  expect(await screen.findByText(/Scoring approval is unavailable/)).toBeVisible();
  await user.type(screen.getByLabelText("Reason"),"Evidence is insufficient");
  await user.click(screen.getByRole("button",{name:"Confirm submission"}));
  expect(await screen.findByText(/Changes saved/)).toBeVisible();
  expect(action).toHaveBeenCalledWith("m-1",{action:"reject",disposition:"ordinary_rejection",reason:"Evidence is insufficient"},expect.any(String),1);
});

it("submits a missing Activity base award with the reviewed token and selected evidence", async () => {
  const user = userEvent.setup();
  vi.spyOn(requestsApi,"reviewVersion").mockResolvedValue({view:"open",requestVersion:2});
  const assigned:RequestSchemas["ManagerDetail"] = {
    ...detail,request:{...detail.request,type:"activity_score_appeal",status:"under_review",version:2,
      student:{id:"student",label:"Fixture student"},requestEtag:'"2"'},
    subjectDetails:{type:"activity_score_appeal",activity:{id:"ACT",label:"Fixture activity"},registrationId:"17"},
    actions:["approve","reject"],assignmentHistory:[],prompts:[],revisions:[{
      revisionId:"1",number:1,kind:"initial",description:"Missing base score",recordedAt,proposedRule:null,
      evidence:[{evidenceId:"20",availability:"available",file:{fileName:"proof.pdf",sizeBytes:200,mimeType:"application/pdf"}}],
    }],
  };
  vi.spyOn(requestsApi,"open").mockResolvedValue({kind:"detail",detail:assigned,receipt});
  vi.spyOn(requestsApi,"reviewContext").mockResolvedValue({
    view:"review",requestVersion:2,reviewRevisionId:"1",decisionToken:"verified-token",blockerCodes:[],potentialMatches:[],
    relatedSourceState:"missing",nextCursor:null,duplicateReview:{priorResults:[],comparators:"available"},
  });
  const action = vi.spyOn(requestsApi,"reviewAction").mockResolvedValue({...receipt,current:{...result,status:"approved"}});
  render(<ManagerRequestReview requestId="m-1" />);
  await user.click(await screen.findByRole("button",{name:"Open for review"}));
  const option = await screen.findByRole("option",{name:"Approve scoring"});
  await user.selectOptions(screen.getByLabelText("Decision"),option);
  await user.type(screen.getByLabelText("Verification basis"),"Official participation is verified");
  expect(screen.getByRole("button",{name:"Confirm submission"})).toBeDisabled();
  await user.click(screen.getByRole("checkbox",{name:"proof.pdf"}));
  await user.click(screen.getByRole("button",{name:"Confirm submission"}));
  expect(action).toHaveBeenCalledWith("m-1",{
    action:"approve",type:"activity_score_appeal",note:undefined,decisionToken:"verified-token",
    verificationBasis:"Official participation is verified",evidenceIds:["20"],
  },expect.any(String),2);
});
