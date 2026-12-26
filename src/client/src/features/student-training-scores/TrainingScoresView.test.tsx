import { fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { http } from "msw";
import { afterEach, expect, it, vi } from "vitest";
import { setTokenProvider } from "@/libs/api-client";
import { readDb } from "@/mocks/db/store";
import { server } from "@/mocks/node";
import { issueToken } from "@/mocks/utils/token";
import { ok } from "@/mocks/utils/envelope";
import { TrainingScoresView } from "./TrainingScoresView";
import { trainingScoresApi } from "./training-scores-api";
import { policyScoreMessages, scoreMessages } from "./messages";

const endpoint="http://localhost:8080/api/v1/training-scores/me";
const en=policyScoreMessages.en, viCopy=policyScoreMessages.vi;
vi.mock("@/hooks/useAuth",()=>({ useAuth:()=>({ user:{ fullName:"Signed-in student",studentNumber:"24001234" } }) }));
afterEach(()=>setTokenProvider(null));

function signIn() {
  const user=readDb().users.find(item=>item.id==="user-001")!;
  const token=issueToken(user).token;
  setTokenProvider(()=>token);
}
const semesters = [
  {semesterId:"20261",academicYear:"2026-2027",name:"Q3/2026",startsOn:"2026-09-01",endsOn:"2027-01-31"},
  {semesterId:"20252",academicYear:"2025-2026",name:"Q1/2026",startsOn:"2026-02-01",endsOn:"2026-06-30"},
];
const display = (en: string, vi: string) => ({ en:{label:en,description:null},vi:{label:vi,description:null} });
const policy = {semesterId:"20261",policyKey:"hcmus-1028-2020-handbook-v1",interpretationRevision:"training-policy-config-v1",resultStage:"live",status:"available",reasonCodes:[]};
const firstRule = {ruleKey:"1.9.activity",rawPoints:"5",effectivePoints:"5",reasonCodes:[],display:display("Academic event","Hoạt động học tập")};
const categories = [
  {category:1,maximum:30,label:"Academic",display:display("Academic","Học tập"),rawPoints:"10",effectivePoints:"10",reasonCodes:[],sections:[{sectionKey:"1.9",display:display("Academic events","Hoạt động học tập"),rawPoints:"10",effectivePoints:"10",reasonCodes:[],rules:[firstRule]}]},
  {category:2,maximum:20,label:"Rules",display:display("Rules","Nội quy"),rawPoints:"0",effectivePoints:"0",reasonCodes:["orientation_override"],sections:[{sectionKey:"2.1",rawPoints:"0",effectivePoints:"0",reasonCodes:[],rules:[]}]},
  {category:3,maximum:25,label:"Social",rawPoints:null,effectivePoints:null,reasonCodes:[],sections:[]},
  {category:4,maximum:25,label:"Community",rawPoints:null,effectivePoints:null,reasonCodes:[],sections:[]},
  {category:5,maximum:30,label:"Incentives",rawPoints:null,effectivePoints:null,reasonCodes:[],sections:[]},
  {category:6,maximum:null,label:"Deductions",rawPoints:"-5",effectivePoints:"-5",reasonCodes:[],sections:[{sectionKey:"6.1",rawPoints:"-5",effectivePoints:"-5",reasonCodes:[],rules:[]}]},
];
const available = {...policy,total:5,minimum:0,maximum:100,provisionalTotal:null,confirmedZero:false,
  semesterCapExcess:0,classificationStatus:"classified",classification:"poor",categories};
const withheld = (status: string, reasonCodes: string[] = []) => ({...policy,semesterId:"20252",policyKey:null,interpretationRevision:null,status,total:null,semesterCapExcess:null,classificationStatus:status,classification:null,categories:[],reasonCodes});
function fixture() {
  server.use(
    http.get(endpoint+"/semesters",()=>ok({items:semesters})),
    http.get(endpoint+"/current-policy-summary",()=>ok(available)),
    http.get(endpoint+"/policy-summary",({request})=>ok(new URL(request.url).searchParams.get("semesterId")==="20261" ? available : withheld("unavailable",["historical_policy"]))),
    http.get(endpoint+"/policy-contributions",({request})=>{
      const category = new URL(request.url).searchParams.get("category");
      const items = category === "1" ? ["First event","Second event"].map((sourceLabel,i)=>({...firstRule,contributionId:String(i),category:1,sectionKey:"1.9",groupKey:"1.9",state:"included",source:"base_award",sourceLabel,adjustmentPoints:null})) : [{...firstRule,contributionId:"zero",category:2,sectionKey:"2.1",groupKey:"2.1",state:"confirmed_zero",source:"non_activity",sourceLabel:"2.1",rawPoints:"0",effectivePoints:"0",adjustmentPoints:null,display:display("Verified compliance","Chấp hành nội quy")}];
      return ok({...policy,items,pagination:{page:1,limit:10,totalItems:items.length,totalPages:1}});
    }),
    http.get("http://localhost:8080/api/v1/requests/filing-options",()=>ok({availability:"empty",activities:[],policySubjects:[],blockerCodes:[],nextCursor:null})),
  );
}

it("defaults to the authoritative current term, renders separate activity rows, and preserves zero and negative values",async()=>{
  signIn(); fixture(); render(<TrainingScoresView language="en"/>);
  expect(await screen.findByText("5 / 100")).toBeVisible();
  expect(screen.getByRole("heading",{name:en.liveScore})).toBeVisible();
  await waitFor(()=>expect(screen.getByRole("combobox",{name:scoreMessages.en.semester})).toHaveValue("20261"));
  const table=screen.getByRole("table",{name:en.categories});
  expect(within(table).getAllByRole("button")).toHaveLength(3);
  expect(within(table).queryByRole("button",{name:"Social"})).toBeNull();
  fireEvent.click(within(table).getByRole("button",{name:"Academic"}));
  expect(await within(table).findByText("First event")).toBeVisible();
  expect(within(table).getByText("Second event")).toBeVisible();
  expect(within(table).queryByText(en.sources.base_award)).toBeNull();
  fireEvent.click(within(table).getByRole("button",{name:"Rules"}));
  expect(await within(table).findByText(en.effects.confirmed_zero)).toBeVisible();
  expect(within(table).getByText(en.reasons.orientation_override)).toBeVisible();
  expect(within(table).getByText("−5")).toBeVisible();
});

it("switches to a historical year without retaining the previous score",async()=>{
  signIn(); fixture(); render(<TrainingScoresView language="vi"/>);
  expect(await screen.findByText("5 / 100")).toBeVisible();
  fireEvent.change(screen.getByRole("combobox",{name:"Năm học"}),{target:{value:"2025-2026"}});
  expect(await screen.findByText("Học kỳ này chưa có chính sách điểm rèn luyện được xác lập.")).toBeVisible();
  expect(screen.getByText(scoreMessages.vi.totalUnavailable)).toBeVisible();
  expect(screen.queryByText("5 / 100")).toBeNull();
  expect(screen.getByRole("combobox",{name:scoreMessages.vi.semester})).toHaveValue("20252");
});

it.each(["preliminary","pending_finalization","final"] as const)("shows the %s publication stage",async resultStage=>{
  signIn(); fixture();
  server.use(http.get(endpoint+"/policy-summary",()=>ok({
    ...available,resultStage,feedbackUntil:"2027-01-25T07:30:00Z",
  })));
  render(<TrainingScoresView language="en"/>);
  expect(await screen.findByText(en[resultStage])).toBeVisible();
  if (resultStage !== "final") expect(screen.getByRole("heading",{name:en.liveScore})).toBeVisible();
  if (resultStage === "preliminary") expect(screen.getByText(/Feedback deadline/)).toBeVisible();
  else expect(screen.queryByText(/Feedback deadline/)).toBeNull();
});

it.each(["incomplete","unavailable","not_assessed","integrity_exception"] as const)("withholds a %s result",async status=>{
  signIn(); fixture(); server.use(http.get(endpoint+"/policy-summary",()=>ok({...withheld(status),semesterId:"20261"})));
  render(<TrainingScoresView language="en"/>);
  for (const notice of await screen.findAllByText(en.states[status])) expect(notice).toBeVisible();
  expect(screen.getByText(scoreMessages.en.totalUnavailable)).toBeVisible();
});

it("shows a verified provisional subtotal and uses admitted category and grade labels",async()=>{
  signIn(); fixture();
  const category = {...categories[0],category:30,display:display("Custom academic","Học tập tùy chỉnh")};
  server.use(http.get(endpoint+"/policy-summary",()=>ok({
    ...available,status:"incomplete",total:null,provisionalTotal:41,maximum:60,classification:null,
    classificationStatus:"incomplete",categories:[category],
  })));
  const view=render(<TrainingScoresView language="en"/>);
  expect(await screen.findByText("41 / 60")).toBeVisible();
  expect(screen.getByText(en.provisional)).toBeVisible();
  expect(screen.queryByText(en.liveScore)).not.toBeInTheDocument();
  expect(screen.getByText(en.classificationStates.incomplete)).toBeVisible();
  expect(screen.getByRole("button",{name:"Custom academic"})).toBeVisible();
  view.unmount();
  server.use(http.get(endpoint+"/policy-summary",()=>ok({
    ...available,total:41,maximum:60,classification:"developing",
    classificationDisplay:display("Developing","Đang phát triển"),categories:[category],
  })));
  render(<TrainingScoresView language="vi"/>);
  expect(await screen.findByText("Đang phát triển")).toBeVisible();
  expect(screen.getByRole("heading",{name:viCopy.liveScore})).toBeVisible();
  expect(screen.getByRole("button",{name:"Học tập tùy chỉnh"})).toBeVisible();
});

it("preserves the owned API detail filters and legacy paths",async()=>{
  signIn();
  const detail=await trainingScoresApi.policyDetail("20261",4,"4.1","4.1.blood",1);
  expect(detail.items).toHaveLength(6);
  expect(detail.interpretationRevision).toBe("function7-v2.2");
  expect((await trainingScoresApi.summary("20261",1)).total).toBe("36.50");
});

it("switches locale without losing the term or expanded rows",async()=>{
  signIn(); fixture(); const view=render(<TrainingScoresView language="en"/>);
  fireEvent.click(await screen.findByRole("button",{name:"Rules"}));
  expect(await screen.findByText("Verified compliance")).toBeVisible();
  view.rerender(<TrainingScoresView language="vi"/>);
  expect(screen.getByRole("combobox",{name:scoreMessages.vi.semester})).toHaveValue("20261");
  expect(await screen.findByText("Chấp hành nội quy")).toBeVisible();
  expect(screen.queryByText(viCopy.sources.non_activity)).toBeNull();
});

it("offers an authorized appeal entry scoped to the selected semester",async()=>{
  signIn(); fixture();
  server.use(http.get("http://localhost:8080/api/v1/requests/filing-options",({request})=>{
    const q=new URL(request.url).searchParams;
    return ok({availability:q.get("type")==="non_activity_score_appeal" && q.get("semesterId")==="20261" ? "ready" : "empty",activities:[],policySubjects:[{subjectRef:"fixture",label:"Fixture"}],blockerCodes:[],nextCursor:null});
  }));
  render(<TrainingScoresView language="en"/>);
  await screen.findByText("5 / 100");
  // The button is remounted when the authoritative semester resolves.
  await waitFor(()=>expect(screen.getByRole("link",{name:"Appeal"})).toBeVisible());
  expect(screen.getByRole("link",{name:"Appeal"})).toHaveAttribute("href","/student/requests/new?type=non_activity_score_appeal&semesterId=20261");
});

it("shows a cumulative zero from finalized results alongside ongoing and incomplete coverage", async()=>{
  signIn(); fixture();
  const queries:string[]=[];
  const finalZero={status:"incomplete",mean:{numerator:"0",denominator:"1"},
    scale:{ref:"fixture",minimum:0,maximum:100},assessedSemesters:1,reason:null,
    coverage:[
      {termRef:"pending",semesterId:"20261",status:"ended_pending"},
      {termRef:"final",semesterId:"20262",status:"assessed"},
      {termRef:"current",semesterId:"20263",status:"ongoing"},
      {termRef:"unmapped",semesterId:null,status:"missing_term"},
    ]};
  const unavailable={status:"unavailable",mean:null,scale:null,assessedSemesters:0,coverage:[],reason:"incompatible_scales"};
  server.use(http.get(endpoint+"/policy-summary",({request})=>{
    const query=new URL(request.url).searchParams;
    queries.push(query.get("includeFinalAggregates") ?? "missing");
    return ok(query.get("semesterId")==="20261" ? {...available,finalAggregates:{academicYear:"2026-2027",annual:finalZero,degree:unavailable}} :
      {...withheld("unavailable",["historical_policy"]),finalAggregates:{academicYear:null,degree:unavailable}});
  }));
  render(<TrainingScoresView language="en"/>);
  const section=within(await screen.findByRole("region",{name:"Final-result averages"}));
  expect(section.getByText("0")).toBeVisible();
  expect(section.getByRole("heading",{name:"Cumulative academic-year average · 2026-2027"})).toBeVisible();
  expect(section.getByRole("heading",{name:"Cumulative degree average"})).toBeVisible();
  expect(section.queryByText("Incomplete final-result coverage")).toBeNull();
  expect(section.queryByText("Finalized, assessed semesters: 1")).toBeNull();
  expect(section.getByText("—")).toBeVisible();
  expect(queries).toEqual(["true"]);
  fireEvent.change(screen.getByRole("combobox",{name:"Academic year"}),{target:{value:"2025-2026"}});
  await screen.findByText("No training-score policy is available for this semester.");
  expect(within(screen.getByRole("region",{name:"Final-result averages"})).queryByText("0")).toBeNull();
  expect(queries).toEqual(["true","true"]);
});


it("shows All as separate semester results and keeps real IDs in requests",async()=>{
 signIn();fixture();
 const calls:string[]=[];
 server.use(http.get(endpoint+"/semesters",()=>ok({items:[...semesters,{semesterId:"20263",academicYear:"2026-2027",name:"Semester 3, 2026-2027",startsOn:"2027-07-01",endsOn:"2027-08-15"}]})),
 http.get(endpoint+"/policy-summary",({request})=>{const id=new URL(request.url).searchParams.get("semesterId")??"";calls.push(id);return ok({...available,semesterId:id});}));
 render(<TrainingScoresView language="en"/>);
 await screen.findByText("5 / 100");
 fireEvent.change(screen.getByRole("combobox",{name:scoreMessages.en.semester}),{target:{value:"all"}});
 await waitFor(()=>expect(calls).toContain("20263"));
 await waitFor(()=>expect(screen.getAllByText("5 / 100")).toHaveLength(2));
 expect(calls).not.toContain("all");
 expect(screen.getByRole("link",{name:"Appeal"})).toHaveAttribute("href","/student/requests");
});
