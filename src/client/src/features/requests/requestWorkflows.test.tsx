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
