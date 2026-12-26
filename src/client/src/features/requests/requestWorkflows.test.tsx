import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "@/libs/api-client";
import { pickCriterion } from "../participation-shared/criterion-test-utils";
import { RecognitionForm } from "./RecognitionForm";
import { StudentRequestList } from "./StudentRequestList";
import { StudentRequestDetail } from "./StudentRequestDetail";
import { StudentRequestActions } from "./StudentRequestActions";
import { ManagerRequestReview } from "./ManagerRequestReview";
import { requestsApi, type RequestDetail, type RequestReceipt, type RequestSchemas } from "./requests-api";
import { workflowCopy } from "./workflow-copy";
import { refreshTestLocale } from "../../../tests/intl";
function changeLanguage(locale: "vi" | "en") { document.cookie = `locale=${locale}; Path=/`; act(() => refreshTestLocale()); }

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
  await pickCriterion(screen,workflowCopy.en.policyRule,rule.ruleKey);
  expect(screen.getByLabelText(workflowCopy.en.policyRule)).toHaveTextContent("1.6 – First round");
  expect(screen.queryByLabelText("Language")).not.toBeInTheDocument();
  changeLanguage("vi");
  expect(screen.getByLabelText(workflowCopy.vi.policyRule)).toHaveTextContent("1.6 – Vòng đầu");
  expect(context).toHaveBeenCalledTimes(1);
});

it("previews explicit Recognition proof before approval and clears the token when a fact changes", async () => {
  const user=userEvent.setup();
  const d=workflowCopy.en;
  const rule={policyKey:"fixture-policy",ruleKey:"3.1.university-or-higher"};
  const assigned:RequestSchemas["ManagerDetail"]={...detail,request:{...detail.request,status:"under_review",
    student:{id:"student",label:"Fixture student"},requestEtag:'"1"'},actions:["approve","reject"],assignmentHistory:[],prompts:[],
    revisions:[{revisionId:"1",number:1,kind:"initial",description:"External competition",recordedAt,proposedRule:null,
      evidence:[{evidenceId:"20",availability:"available",file:{fileName:"proof.pdf",sizeBytes:200,mimeType:"application/pdf"}}]}]};
  vi.spyOn(requestsApi,"reviewVersion").mockResolvedValue({view:"open",requestVersion:1});
  vi.spyOn(requestsApi,"open").mockResolvedValue({kind:"detail",detail:assigned,receipt});
  vi.spyOn(requestsApi,"reviewContext").mockResolvedValue({view:"review",requestVersion:1,reviewRevisionId:"1",
    recognitionProofRequired:true,blockerCodes:[],potentialMatches:[],relatedSourceState:"missing",nextCursor:null,
    duplicateReview:{priorResults:[],comparators:"essential_unavailable"},
    policyChoices:[{rule,semesterId:"1",label:"Competition",proofFacts:[{id:"competition.firstRoundCompleted",type:"boolean"}]}]});
  const preview=vi.spyOn(requestsApi,"previewRecognition").mockResolvedValue({decisionToken:"verified-proof",points:10});
  const act=vi.spyOn(requestsApi,"reviewAction").mockResolvedValue({...receipt,current:{...result,status:"approved"}});
  render(<ManagerRequestReview requestId="m-1"/>);
  await user.click(await screen.findByRole("button",{name:"Open for review"}));
  await user.selectOptions(screen.getByLabelText(d.decision),await screen.findByRole("option",{name:d.approve}));
  await pickCriterion(screen,d.policyRule,rule.ruleKey);
  await user.type(screen.getByLabelText(d.basis),"Current attachment checked");
  await user.type(screen.getByLabelText(d.occurrenceBasis),"Published official results");
  await user.type(screen.getByLabelText(d.occurrenceReference),"issuer and event");
  await user.type(screen.getByLabelText(d.occurrenceTime),"2026-09-14T09:00:00+07:00");
  await user.type(screen.getByLabelText(d.ruleBasis),"University competition");
  await user.type(screen.getByLabelText(d.entitlementBasis),"Independent eligible award");
  await user.click(screen.getByRole("checkbox",{name:"proof.pdf"}));
  await user.click(screen.getByRole("checkbox",{name:d.verifiedExternalSubject}));
  await user.selectOptions(screen.getByLabelText(d.proofEvidence),"20");
  const firstRound=screen.getByLabelText(d.firstRoundCompleted);
  await user.selectOptions(firstRound,"true");
  const confirm=screen.getByRole("button",{name:"Confirm submission"});
  expect(confirm).toBeDisabled();
  const verify=screen.getByRole("button",{name:d.verifyProof});
  await user.click(verify);
  expect(await screen.findByText(`${d.policyAward} 10`)).toBeVisible();
  expect(preview).toHaveBeenCalledWith("m-1",expect.objectContaining({rule,recognitionProof:{evidenceId:"20",externalSubjectVerified:true,eligible:true,
    achievementReference:undefined,facts:{"competition.firstRoundCompleted":{status:"verified",value:true}}}}),1);
  await user.selectOptions(firstRound,"false");
  expect(confirm).toBeDisabled();
  await user.selectOptions(firstRound,"true");
  await user.click(confirm);
  expect(act).toHaveBeenCalledWith("m-1",expect.objectContaining({action:"approve",decisionToken:"verified-proof",requestedPoints:undefined}),expect.any(String),1);
});

it("previews explicit Non-Activity Appeal proof before sending an exact already-reflected decision", async () => {
  const user=userEvent.setup();
  const d=workflowCopy.en;
  const rule={policyKey:"fixture-policy",ruleKey:"1.1.compliance"};
  const assigned:RequestSchemas["ManagerDetail"]={...detail,request:{...detail.request,type:"non_activity_score_appeal",status:"under_review",
    student:{id:"student",label:"Fixture student"},requestEtag:'"1"'},actions:["reject"],assignmentHistory:[],prompts:[],
    subjectDetails:{type:"non_activity_score_appeal",claim:"missing",policySubject:{subjectRef:"assessment:1.1",kind:"semester_assessment",label:"Compliance"}},
    revisions:[{revisionId:"1",number:1,kind:"initial",description:"Missing compliance credit",recordedAt,proposedRule:null,
      evidence:[{evidenceId:"20",availability:"available",file:{fileName:"proof.pdf",sizeBytes:200,mimeType:"application/pdf"}}]}]};
  vi.spyOn(requestsApi,"reviewVersion").mockResolvedValue({view:"open",requestVersion:1});
  vi.spyOn(requestsApi,"open").mockResolvedValue({kind:"detail",detail:assigned,receipt});
  vi.spyOn(requestsApi,"reviewContext").mockResolvedValue({view:"review",requestVersion:1,reviewRevisionId:"1",
    nonActivityProofRequired:true,blockerCodes:[],potentialMatches:[],relatedSourceState:"recorded",nextCursor:null,
    duplicateReview:{priorResults:[],comparators:"available"},policyChoices:[{rule,semesterId:"1",label:"Compliance",
      proofFacts:[{id:"compliance.academicSatisfied",type:"boolean"}]}]});
  const check=vi.spyOn(requestsApi,"previewScoringProof").mockResolvedValue({decisionToken:"verified-proof",points:15,relatedResultRef:"training-evidence:fixture"});
  const act=vi.spyOn(requestsApi,"reviewAction").mockResolvedValue({...receipt,current:{...result,status:"rejected"}});
  render(<ManagerRequestReview requestId="m-1"/>);
  await user.click(await screen.findByRole("button",{name:"Open for review"}));
  await user.selectOptions(screen.getByLabelText(d.decision),await screen.findByRole("option",{name:d.alreadyReflected}));
  await pickCriterion(screen,d.policyRule,rule.ruleKey);
  await user.type(screen.getByLabelText(d.reason),"A current effective record matches");
  await user.type(screen.getByLabelText(d.basis),"Verified the current attachment");
  await user.click(screen.getByRole("checkbox",{name:"proof.pdf"}));
  await user.click(screen.getByRole("checkbox",{name:d.verifiedAppealEligibility}));
  await user.selectOptions(screen.getByLabelText(d.proofEvidence),"20");
  await user.selectOptions(screen.getByLabelText("Academic requirements satisfied"),"true");
  const confirm=screen.getByRole("button",{name:"Confirm submission"});
  expect(confirm).toBeDisabled();
  await user.click(screen.getByRole("button",{name:d.verifyProof}));
  expect(await screen.findByText(`${d.policyAward} 15`)).toBeVisible();
  expect(check).toHaveBeenCalledWith("m-1",expect.objectContaining({recordChange:expect.objectContaining({operation:"record_missing",
    value:{kind:"rule",rule},policyProof:expect.objectContaining({evidenceId:"20",eligible:true})})}),1);
  await user.click(confirm);
  expect(act).toHaveBeenCalledWith("m-1",expect.objectContaining({disposition:"already_reflected",decisionToken:"verified-proof",
    relatedResultRef:"training-evidence:fixture"}),expect.any(String),1);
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
  expect(screen.queryByLabelText("Language")).not.toBeInTheDocument();
  changeLanguage("vi");
  expect(document.cookie).toContain("locale=vi");
  expect(screen.getByText("Đã đóng thời gian khiếu nại")).toBeVisible();
  expect(screen.getByRole("button",{name:"Kiểm tra đề nghị"})).toBeDisabled();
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


it("uses the owned appeal criterion display in both global locales without a detail fetch per card", async () => {
  const display = { en:{label:"Research award",description:null},vi:{label:"Giải thưởng nghiên cứu",description:null} };
  const fetchDetail = vi.spyOn(requestsApi,"detail");
  vi.spyOn(requestsApi,"list").mockResolvedValue({items:[{...detail.request,type:"non_activity_score_appeal",subjectLabel:"achievement:5.3",subjectDisplay:display}],nextCursor:null});
  render(<StudentRequestList />);
  expect(await screen.findByRole("link",{name:"Appeal for criterion 5.3 – Research award"})).toHaveAttribute("href","/student/requests/m-1");
  changeLanguage("vi");
  expect(screen.getByRole("link",{name:"Khiếu nại tiêu chí 5.3 – Giải thưởng nghiên cứu"})).toBeVisible();
  expect(fetchDetail).not.toHaveBeenCalled();
});

it("renders the recorded revision rule label in both global locales", async () => {
  vi.spyOn(requestsApi,"detail").mockResolvedValue({...detail,request:{...detail.request,semesterId:null},actions:[],revisions:[{
    revisionId:"1",number:1,kind:"initial",recordedAt,description:detail.description,
    proposedRule:{policyKey:"fixture-policy",ruleKey:"5.3.team-or-award"},
    proposedRuleDisplay:{en:{label:"Research award",description:null},vi:{label:"Giải thưởng nghiên cứu",description:null}},evidence:[]
  }]});
  render(<StudentRequestDetail requestId="m-1" />);
  expect(await screen.findByText(/Suggested criterion · Research award/)).toBeVisible();
  changeLanguage("vi");
  expect(screen.getByText(/Giải thưởng nghiên cứu/)).toBeVisible();
});
