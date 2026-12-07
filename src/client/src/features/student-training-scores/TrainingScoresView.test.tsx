import { fireEvent, render, screen, within } from "@testing-library/react";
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
async function selectTerm(locale:"en"|"vi",id:string) {
  const control=await screen.findByRole("combobox",{name:scoreMessages[locale].semester});
  await screen.findByRole("option",{name:id==="20261"?"Q3/2026":"Q1/2027"});
  fireEvent.change(control,{target:{value:id}});
}

it("U09 shows all six categories, rule filters, orientation override and source amounts",async()=>{
  signIn();
  render(<TrainingScoresView language="en"/>);
  await selectTerm("en","20261");
  expect(await screen.findByText("25 / 100")).toBeVisible();
  expect(screen.getByText("function7-v2.2")).toBeVisible();
  expect(screen.getByText("Poor")).toBeVisible();
  const table=screen.getByRole("table",{name:en.categories});
  expect(within(table).getAllByRole("button")).toHaveLength(6);
  fireEvent.click(within(table).getByRole("button",{name:en.categoryNames[1]}));
  const regulations=within(screen.getByRole("region",{name:en.categoryNames[1]}));
  expect(await regulations.findByRole("table",{name:en.contributions})).toBeVisible();
  expect(regulations.getAllByText(en.reasons.orientation_override).length).toBeGreaterThan(0);
  fireEvent.change(regulations.getByRole("combobox",{name:en.rule}),{target:{value:"2.1.compliance"}});
  const contributions=within(await regulations.findByRole("table",{name:en.contributions}));
  expect(contributions.getByText("15")).toBeVisible();
  expect(contributions.getByText("0")).toBeVisible();
  expect(contributions.getByText(en.sources.non_activity)).toBeVisible();
  fireEvent.click(within(table).getByRole("button",{name:en.categoryNames[0]}));
  const academic=within(screen.getByRole("region",{name:en.categoryNames[0]}));
  expect(await academic.findByText(en.effects.confirmed_zero)).toBeVisible();
});

it("U07 withholds an integrity total in Vietnamese and removes a prior semester score",async()=>{
  signIn();
  render(<TrainingScoresView language="vi"/>);
  await selectTerm("vi","20261");
  expect(await screen.findByText("25 / 100")).toBeVisible();
  await selectTerm("vi","20262");
  expect(await screen.findByText(viCopy.states.integrity_exception)).toBeVisible();
  expect(screen.getByText(scoreMessages.vi.totalUnavailable)).toBeVisible();
  expect(screen.queryByText("25 / 100")).toBeNull();
});

it.each(["incomplete","unavailable","not_assessed"] as const)("U08 presents a withheld %s result separately from classification",async status=>{
  signIn();
  server.use(http.get(endpoint+"/policy-summary",()=>ok({
    semesterId:"20261",policyKey:null,interpretationRevision:null,status,total:null,semesterCapExcess:null,
    classificationStatus:status,classification:null,categories:[],reasonCodes:[],
  })));
  render(<TrainingScoresView language="en"/>);
  await selectTerm("en","20261");
  expect((await screen.findAllByText(en.states[status])).length).toBeGreaterThan(0);
  expect(screen.getByText(scoreMessages.en.totalUnavailable)).toBeVisible();
});

it("new MSW detail filters preserve owned policy attribution and legacy paths",async()=>{
  signIn();
  const detail=await trainingScoresApi.policyDetail("20261",4,"4.1","4.1.blood",1);
  expect(detail.items).toHaveLength(6);
  expect(detail.interpretationRevision).toBe("function7-v2.2");
  expect((await trainingScoresApi.summary("20261",1)).total).toBe("36.50");
});
