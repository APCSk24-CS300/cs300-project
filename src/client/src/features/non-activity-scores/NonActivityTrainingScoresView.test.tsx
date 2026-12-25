import { fireEvent, render, screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, expect, it } from "vitest";
import { setTokenProvider } from "@/libs/api-client";
import { readDb } from "@/mocks/db/store";
import { server } from "@/mocks/node";
import { issueToken } from "@/mocks/utils/token";
import { ok } from "@/mocks/utils/envelope";
import { NonActivityTrainingScoresView } from "./NonActivityTrainingScoresView";
import { nonActivityScoreApi as api } from "./non-activity-score-api";
import { evidenceMessages } from "./messages";

const url="http://localhost:8080/api/v1/manager";
const en=evidenceMessages.en, vi=evidenceMessages.vi;
afterEach(()=>setTokenProvider(null));
function token() {
  const jwt=issueToken(readDb().users.find(user=>user.id==="user-002")!).token;
  setTokenProvider(()=>jwt);
}
function open(language="en") {
  token();
  render(<NonActivityTrainingScoresView language={language}/>);
}
async function choose(label:string,value:string,container:Pick<typeof screen,"findByRole">=screen) {
  fireEvent.change(await container.findByRole("combobox",{name:label}),{ target:{value} });
}
async function selectScope(language:"en"|"vi"="en",semester="20261") {
  const m=evidenceMessages[language];
  await choose(m.faculty,"120");
  await choose(m.semester,semester);
}
function type(label:string,value:string,container:Pick<typeof screen,"getByLabelText">=screen) {
  fireEvent.change(container.getByLabelText(label),{ target:{value} });
}
function click(label:string,container:Pick<typeof screen,"getByRole">=screen) {
  fireEvent.click(container.getByRole("button",{ name:label }));
}

it("confirms the reviewed revision and the exact no-award subjects from the Activity scoring screen",async()=>{
  token();
  const endpoint = url+"/training-score-evidence/activities/p1/finalization";
  let command: unknown;
  server.use(
    http.get(url+"/training-score-evidence/options",()=>ok({
      policyKey:"fixture",interpretationRevision:"1",semesterId:"20261",groups:[],activityFinalizationAvailable:true,
    })),
    http.get(url+"/training-score-evidence/records",()=>ok({
      items:[],pagination:{ page:1,limit:20,total:0,totalPages:0 },
    })),
    http.get(endpoint,()=>ok({
      status:"ready",officialVersion:3,semesterId:20261,reviewToken:"reviewed-revision",
      subjects:[{ studentId:"award",status:"reviewed_award",feedbackUntil:null },
        { studentId:"no-award",status:"requires_no_award_confirmation",feedbackUntil:null }],
    })),
    http.post(endpoint,async({ request })=>{
      command = [request.headers.get("If-Match"),await request.json()];
      return ok({ status:"closed",officialVersion:3,semesterId:20261,closedAt:"2026-12-22T00:00:00Z" });
    }),
  );
  render(<NonActivityTrainingScoresView activityId="p1" language="en"/>);
  fireEvent.click(await screen.findByRole("button",{ name:"Finalize activity scores" }));
  const dialog = within(await screen.findByRole("dialog"));
  expect(await dialog.findByText(/no-award · No award to confirm/)).toBeVisible();
  expect(dialog.getByText(/irreversible/)).toBeVisible();
  expect(dialog.getByRole("button",{ name:"Finalize activity scores" })).toBeDisabled();
  fireEvent.click(dialog.getByRole("checkbox"));
  click("Finalize activity scores",dialog);
  expect(await screen.findByText("Activity scores are finalized.")).toBeVisible();
  expect(command).toEqual(['"reviewed-revision"',{ confirmed:true,noAwardStudents:["no-award"] }]);
});

it("shows Vietnamese unavailable authority and historical policy states",async()=>{
  let failed=false;
  server.use(http.get(url+"/non-activity-scores/faculties",()=>{
    if (failed) return;
    failed=true;
    return HttpResponse.json({ success:false,code:"FACULTY_EVIDENCE_UNAVAILABLE",message:"blocked" },{ status:503 });
  }));
  open("vi");
  expect(await screen.findByText(vi.authority)).toBeVisible();
  click(vi.retry);
  await selectScope("vi","20251");
  expect(await screen.findByText(vi.configuration)).toBeVisible();
});

it("L04/L08 confirms a manual explicit zero, then performs a reviewed correction",async()=>{
  open();
  await selectScope();
  await choose(en.group,"gpa");
  type(en.student,"23127004",within(screen.getByRole("region",{name:en.manual})));
  await choose(en.choice,"points");
  type(en.points,"0");
  click(en.review);
  expect(await screen.findByRole("table",{ name:en.preview })).toBeVisible();
  const code=screen.getByText(/^NONACT-20261-GPA-/).textContent;
  click(en.selectAll);
  click(en.confirm);
  let dialog=within(await screen.findByRole("dialog"));
  click(en.confirm,dialog);
  const receipt=await screen.findByRole("table",{ name:en.receipt });
  expect(within(receipt).getByText("0")).toBeVisible();
  const records=await screen.findByRole("table",{ name:en.records });
  click(en.correct,within(records));
  dialog=within(await screen.findByRole("dialog"));
  expect(dialog.getByRole("textbox",{ name:en.occurrence })).toHaveValue(code);
  expect(dialog.getByRole("textbox",{ name:en.occurrence })).toHaveAttribute("readonly");
  type(en.reason,"Checked semester assessment",dialog);
  fireEvent.change(dialog.getByRole("combobox",{ name:en.choice }),{ target:{value:"points"} });
  type(en.points,"10",dialog);
  click(en.save,dialog);
  expect(await screen.findByRole("table",{ name:en.preview })).toBeVisible();
  click(en.selectAll);
  click(en.confirm);
  dialog=within(await screen.findByRole("dialog"));
  expect(dialog.getByRole("button",{ name:en.confirm })).toBeDisabled();
  fireEvent.click(dialog.getByRole("checkbox",{ name:en.acknowledge }));
  click(en.confirm,dialog);
  expect(within(await screen.findByRole("table",{name:en.receipt})).getByText(en.corrected)).toBeVisible();
});

it("L02/L10/L22 reviews CSV, repairs or excludes invalid rows and confirms the chosen grouped row",async()=>{
  open();
  await selectScope();
  expect(await screen.findByRole("link",{ name:en.xlsx })).toHaveAttribute("href","/templates/training-evidence.xlsx");
  const ref="csv-ui-"+crypto.randomUUID();
  const data="studentNumber,groupKey,occurrenceRef,action,kind,ruleKey\n"+
    ["23127001,4.1.blood,"+ref+",record,rule,4.1.blood","23127001,4.1.blood,"+ref+",record,rule,4.1.blood",
      "23127001,4.1.blood,bad,record,rule,unknown"].join("\n");
  fireEvent.change(screen.getByLabelText(en.file),{ target:{ files:[new File([data],"entries.csv",{type:"text/csv"})] } });
  click(en.upload);
  expect(await screen.findByText(en.duplicate)).toBeVisible();
  const invalid=screen.getByText(en.invalid).closest("tr")!;
  click(en.repair,within(invalid));
  const dialog=within(await screen.findByRole("dialog"));
  type(en.student,"23127001",dialog);
  fireEvent.change(dialog.getByRole("combobox",{ name:en.group }),{ target:{value:"4.1.blood"} });
  type(en.sourceReference,"Blood Bank / "+ref+"-repair",dialog);
  type(en.sourceVerification,"Verified the issuer receipt",dialog);
  fireEvent.change(dialog.getByRole("combobox",{ name:en.choice }),{ target:{value:"rule:4.1.blood"} });
  click(en.save,dialog);
  await screen.findByRole("checkbox",{ name:en.select+" 3" });
  const third=screen.getByRole("checkbox",{ name:en.select+" 3" }).closest("tr")!;
  click(en.exclude,within(third));
  expect(await screen.findByText(en.excluded)).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox",{name:en.select+" 1, 2"}));
  click(en.confirm);
  click(en.confirm,within(await screen.findByRole("dialog")));
  expect(within(await screen.findByRole("table",{name:en.receipt})).getByText(en.recorded)).toBeVisible();
});

it("collects the verified source for a repeatable manual entry and displays its generated code",async()=>{
  open();
  await selectScope();
  await choose(en.group,"4.1.blood");
  type(en.student,"23127001",within(screen.getByRole("region",{name:en.manual})));
  await choose(en.choice,"rule:4.1.blood");
  expect(screen.queryByRole("textbox",{ name:en.occurrence })).toBeNull();
  expect(screen.getByRole("button",{ name:en.review })).toBeDisabled();
  type(en.sourceReference,"Blood Bank / UI-"+crypto.randomUUID());
  type(en.sourceVerification,"Matched the issuer receipt");
  click(en.review);
  const preview=within(await screen.findByRole("table",{ name:en.preview }));
  expect(preview.getByText(/^NONACT-20261-4-1-BLOOD-/)).toBeVisible();
});

it("previews Activity-backed semester Base with typed counts and reports a held score",async()=>{
  let posted:unknown;
  server.use(
    http.get(url+"/training-score-evidence/options",({ request })=>{
      const base=new URL(request.url).searchParams.get("kind")==="base_activity";
      return ok({ policyKey:"fixture",interpretationRevision:"fixture",semesterId:"20261",
        proof:{ lane:base ? "base_activity" : "non_activity",packageDigest:"a".repeat(64),populationRef:"fixture" },
        groups:base ? [{ groupKey:"2.2",sectionKey:"2.2",category:2,identity:"semester_assessment",requiresVerificationBasis:true,
          awardEffect:"contribution",allowedPoints:[],allowedStatuses:[],rules:[{ ruleKey:"2.2.course-feedback",label:"Course feedback",fixedPoints:5,
            proofFacts:[{ id:"academic.registeredCourses",type:"integer" },{ id:"academic.completedCourseFeedback",type:"integer" },
              { id:"academic.finalYear",type:"boolean" },{ id:"academic.programFeedbackCompleted",type:"boolean" }] }] }] : [],
      });
    }),
    http.get(url+"/training-score-evidence/records",()=>ok({ items:[],pagination:{ page:1,totalPages:1 } })),
    http.post(url+"/training-score-evidence/previews",async({ request })=>{
      posted=await request.json();
      return HttpResponse.json({ data:{ previewId:"fixture",revision:1,status:"open",items:[{
        rowId:"1",inputRows:[1],disposition:"ready",proposedPoints:null,deltaPoints:null,input:{ action:"record",studentNumber:"S",groupKey:"2.2" },
        issues:[{ code:"POLICY_PROOF_UNAVAILABLE",message:"unavailable" }],
      }] } },{ status:201,headers:{ ETag:'"fixture:1"' } });
    }),
  );
  token();
  render(<NonActivityTrainingScoresView language="en" activityId="survey" baseActivity />);
  await choose(en.group,"2.2");
  type(en.student,"S");
  type(en.sourceReference,"Faculty feedback register");
  type(en.sourceRevision,"7");
  type(en.factLabels.academic_registeredCourses,"6");
  type(en.factLabels.academic_completedCourseFeedback,"4");
  await choose(en.factLabels.academic_finalYear,"true");
  await choose(en.verification,"true");
  type(en.attestation,"Checked the term register");
  click(en.review);
  expect(await screen.findByText(en.held)).toBeVisible();
  expect(posted).toMatchObject({ scope:{ kind:"base_activity",activityId:"survey" },rows:[{ policyProof:{ lane:"base_activity",unit:{ kind:"semester" },facts:{
    "academic.registeredCourses":{ status:"verified",value:6 },"academic.completedCourseFeedback":{ status:"verified",value:4 },
    "academic.finalYear":{ status:"verified",value:true },"academic.programFeedbackCompleted":{ status:"unknown" },
  } } }] });
});

it("publishes verified assessment facts with the current revision",async()=>{
  let posted:unknown;
  server.use(
    http.get(url+"/training-score-evidence/assessment-context",()=>ok({ discipline:"none",disability:false,suspended:false,expelled:false,
      handbookStatus:null,verifiedAt:"2026-12-20T12:00:00.000001Z",editable:true })),
    http.post(url+"/training-score-evidence/assessment-context",async({request})=>{
      posted=await request.json();
      return ok({ discipline:"warning",disability:false,suspended:false,expelled:false,handbookStatus:null,verifiedAt:"2026-12-20T12:00:01.000001Z" });
    }),
  );
  open();await selectScope();
  const panel=(await screen.findByText("Scoring assessment context")).closest("details")!;
  fireEvent.click(within(panel).getByText("Scoring assessment context"));
  type(en.student,"S",within(panel));
  click("Load assessment context",within(panel));
  await within(panel).findByLabelText("Discipline");
  await choose("Discipline","warning",within(panel));
  type(en.reason,"Verified assessment facts",within(panel));
  click(en.confirm,within(panel));
  expect(await within(panel).findByText(en.receipt)).toBeVisible();
  expect(posted).toMatchObject({studentNumber:"S",expectedVerifiedAt:"2026-12-20T12:00:00.000001Z",facts:{discipline:"warning"}});
});

it("L11 MSW returns the original receipt on exact replay with conditional headers",async()=>{
  token();
  const scope={kind:"non_activity",facultyId:"120",semesterId:"20261"} as const;
  const result=await api.create({scope,rows:[{ studentNumber:"23127001",groupKey:"4.1.blood",action:"record",
    occurrenceRef:"client-replay-"+crypto.randomUUID(),value:{kind:"rule",ruleKey:"4.1.blood"} }]});
  const key=crypto.randomUUID();
  const body={confirmedRowIds:[result.data.items[0].rowId]};
  const receipt=await api.confirm(result.data.previewId,result.etag,key,body);
  expect(await api.confirm(result.data.previewId,result.etag,key,body)).toEqual(receipt);
  expect(receipt.items[0].record.rawPoints).toBe("5");
});

it("L05 revokes an existing occurrence with a reason and explicit acknowledgement",async()=>{
  token();
  const scope={kind:"non_activity",facultyId:"120",semesterId:"20261"} as const;
  const ref="revocation-ui-"+crypto.randomUUID();
  const preview=await api.create({scope,rows:[{ studentNumber:"23127001",groupKey:"4.1.blood",action:"record",
    occurrenceRef:ref,value:{kind:"rule",ruleKey:"4.1.blood"} }]});
  await api.confirm(preview.data.previewId,preview.etag,crypto.randomUUID(),{ confirmedRowIds:[preview.data.items[0].rowId] });
  open();
  await selectScope();
  const record=(await screen.findByText(ref)).closest("tr")!;
  click(en.revoke,within(record));
  let dialog=within(await screen.findByRole("dialog"));
  type(en.reason,"Incorrect occurrence",dialog);
  click(en.save,dialog);
  await screen.findByRole("table",{name:en.preview});
  click(en.selectAll);
  click(en.confirm);
  dialog=within(await screen.findByRole("dialog"));
  expect(dialog.getByRole("button",{name:en.confirm})).toBeDisabled();
  fireEvent.click(dialog.getByRole("checkbox",{name:en.acknowledge}));
  click(en.confirm,dialog);
  expect(within(await screen.findByRole("table",{name:en.receipt})).getByText(en.revoked)).toBeVisible();
});

it("O04 mock review and confirmation reject a reused occurrence under another fixture rule",async()=>{
  token();
  const scope={ kind:"non_activity",facultyId:"120",semesterId:"20261" } as const;
  const ref="overlap-ui-"+crypto.randomUUID();
  const input=(ruleKey:string)=>({ studentNumber:"23127001",groupKey:ruleKey,occurrenceRef:ref,
    action:"record" as const,value:{ kind:"rule" as const,ruleKey } });
  const first=await api.create({ scope,rows:[input("4.1.blood")] });
  const competing=await api.create({ scope,rows:[input("1.1.violation")] });
  expect(competing.data.items[0].disposition).toBe("ready");
  await api.confirm(first.data.previewId,first.etag,crypto.randomUUID(),{ confirmedRowIds:["1"] });
  await expect(api.confirm(competing.data.previewId,competing.etag,crypto.randomUUID(),
    { confirmedRowIds:["1"] })).rejects.toMatchObject({ status:409 });
  const refreshed=await api.create({ scope,rows:[input("1.1.violation")] });
  expect(refreshed.data.items[0].disposition).toBe("conflict");
});


it("H08/H10 reviews and confirms a bilingual activity award through the shared MSW lifecycle",async()=>{
  token();
  render(<NonActivityTrainingScoresView activityId="UC21-B3-VERIFIED" language="vi"/>);
  expect(await screen.findByRole("heading",{name:"Điểm thưởng bổ sung"})).toBeVisible();
  expect(screen.queryByRole("combobox",{name:vi.faculty})).toBeNull();
  await choose(vi.group,"1.3.2.organizing-role");
  type(vi.student,"23127999");
  await choose(vi.choice,"rule:1.3.2.organizer");
  expect(screen.getByRole("button",{name:vi.review})).toBeDisabled();
  type(vi.attestation,"Đã xác minh vai trò tổ chức");
  click(vi.review);
  expect(await screen.findByRole("table",{name:vi.preview})).toBeVisible();
  click(vi.selectAll);
  click(vi.confirm);
  click(vi.confirm,within(await screen.findByRole("dialog")));
  const receipt=await screen.findByRole("table",{name:vi.receipt});
  expect(within(receipt).getByText("10")).toBeVisible();
  expect(within(await screen.findByRole("table",{name:vi.records})).getByText("23127999")).toBeVisible();
});

it.each([false,true])("localizes both evidence scopes without resetting group, rule or draft (activity=%s)",async activity=>{
  token();
  const display=(en: string, vi: string)=>({en:{label:en,description:null},vi:{label:vi,description:null}});
  const scopes: string[]=[];
  server.use(http.get(url+"/training-score-evidence/options",({request})=>{
    scopes.push(new URL(request.url).searchParams.get("kind") ?? "");
    return ok({policyKey:"hcmus-1028-2020-handbook-v1",interpretationRevision:"training-policy-config-v1",
      semesterId:"20261",groups:[{groupKey:"1.9",sectionKey:"1.9",category:1,
        identity:activity?"activity_group":"occurrence",awardEffect:"contribution",requiresOccurrenceRef:!activity,
        allowedStatuses:[],allowedPoints:[],display:display("Academic activities","Hoạt động học thuật"),
        rules:[{ruleKey:"1.9.seminar",label:"Legacy fallback",fixedPoints:5,minimumPoints:null,maximumPoints:null,
          display:display("Seminar","Hội thảo")}]}]});
  }));
  const props=activity?{activityId:"UC21-B3-VERIFIED"}:{};
  const view=render(<NonActivityTrainingScoresView {...props} language="en"/>);
  if(!activity) await selectScope();
  expect(await screen.findByRole("option",{name:"Academic activities"})).toBeVisible();
  await choose(en.group,"1.9");
  await choose(en.choice,"rule:1.9.seminar");
  type(en.student,"23127999",within(screen.getByRole("region",{name:en.manual})));
  view.rerender(<NonActivityTrainingScoresView {...props} language="vi"/>);
  expect(screen.getByRole("option",{name:"Hoạt động học thuật"})).toBeVisible();
  expect(screen.getByRole("option",{name:"Hội thảo (1.9.seminar)"})).toBeVisible();
  expect(screen.getByRole("combobox",{name:vi.group})).toHaveValue("1.9");
  expect(screen.getByRole("combobox",{name:vi.choice})).toHaveValue("rule:1.9.seminar");
  expect(within(screen.getByRole("region",{name:vi.manual})).getByLabelText(vi.student)).toHaveValue("23127999");
  expect(scopes).toEqual([activity?"additional_award":"non_activity"]);
});
