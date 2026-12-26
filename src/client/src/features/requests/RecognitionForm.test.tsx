import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setTokenProvider } from "@/libs/api-client";
import { readDb } from "@/mocks/db/store";
import { server } from "@/mocks/node";
import { createRecognitionFixtures } from "@/mocks/requestRecognitionHandlers";
import { issueToken } from "@/mocks/utils/token";
import { pickCriterion } from "../participation-shared/criterion-test-utils";
import { RecognitionForm } from "./RecognitionForm";
import { StudentRequestDetail } from "./StudentRequestDetail";
import { StudentRequestList } from "./StudentRequestList";
import { requestsApi } from "./requests-api";
import { refreshTestLocale } from "../../../tests/intl";
function changeLanguage(locale: "vi" | "en") { document.cookie = `locale=${locale}; Path=/`; act(()=>refreshTestLocale()); }

beforeEach(() => {
  document.cookie = "locale=en; Path=/";
  setTokenProvider(() => issueToken(readDb().users.find(user => user.id === "user-001")!).token);
});
afterEach(() => setTokenProvider(null));

const pdf = () => new File(["%PDF-1.7\nFixture\n%%EOF"], "proof.pdf", { type: "application/pdf" });
const fill = async () => {
  await screen.findByRole("option", { name: /Community service/ });
  fireEvent.change(screen.getByLabelText("External activity title"), { target: { value: "External workshop" } });
  fireEvent.change(screen.getByLabelText("What should be recognized?"), { target: { value: "One volunteer entitlement" } });
  await userEvent.selectOptions(screen.getByLabelText("Category"), "community");
  await waitFor(() => expect(screen.getByRole("button", { name: "Review request" })).toBeEnabled());
};

it("recovers a lost response with the same request, then reloads the saved detail", async () => {
  const { filing, tracking } = createRecognitionFixtures({ loseFirstResponse: true });
  server.use(...filing, ...tracking);
  const view = render(<RecognitionForm />);
  await fill();
  await userEvent.upload(screen.getByLabelText("Evidence"), pdf());
  await userEvent.click(screen.getByRole("button", { name: "Review request" }));
  const dialog = await screen.findByRole("dialog", { name: "Review request" });
  expect(within(dialog).getByText("No rule suggestion")).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole("button", { name: "Confirm submission" }));
  const retry = await within(dialog).findByRole("button", { name: "Try again" });
  expect(within(dialog).getByRole("button", { name: "Back to edit" })).toBeDisabled();
  await userEvent.click(retry);
  await screen.findByText("Request saved");
  expect(screen.getByRole("link", { name: "View saved request" })).toHaveAttribute("href", "/student/requests/m-1");
  expect((await requestsApi.list()).items.map(item=>item.requestId)).toEqual(["m-1"]);
  view.unmount();
  const list = render(<StudentRequestList />);
  expect(await screen.findByRole("link", { name: "External workshop" })).toBeInTheDocument();
  list.unmount();
  render(<StudentRequestDetail requestId="m-1" />);
  expect(await screen.findByText("One volunteer entitlement")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Download proof.pdf" })).toBeEnabled();
  expect(await (await requestsApi.evidence("m-1", "1", "attachment")).text()).toContain("%PDF-1.7");
});

it("keeps valid input on missing evidence and can cancel without writing, with a Vietnamese view", async () => {
  const { filing, tracking } = createRecognitionFixtures();
  server.use(...filing, ...tracking);
  render(<RecognitionForm />);
  await fill();
  await userEvent.click(screen.getByRole("button", { name: "Review request" }));
  expect(screen.getByText("Choose at least one evidence file.")).toBeInTheDocument();
  expect(screen.getByLabelText("External activity title")).toHaveValue("External workshop");
  changeLanguage("vi");
  expect(screen.getByText("Chọn ít nhất một tệp minh chứng.")).toBeInTheDocument();
  expect(screen.getByLabelText("Tên hoạt động bên ngoài")).toHaveValue("External workshop");
  changeLanguage("en");
  expect(screen.getByText("Choose at least one evidence file.")).toBeInTheDocument();
  await userEvent.upload(screen.getByLabelText("Evidence"), pdf());
  await userEvent.click(screen.getByRole("button", { name: "Review request" }));
  const dialog = await screen.findByRole("dialog", { name: "Review request" });
  fireEvent(dialog, new Event("cancel", { bubbles: true, cancelable: true }));
  await waitFor(() => expect(dialog).not.toHaveAttribute("open"));
  await userEvent.click(screen.getByRole("button", { name: "Discard draft" }));
  expect((await requestsApi.list()).items).toHaveLength(0);
  expect(screen.getByLabelText("External activity title")).toHaveValue("");
  await userEvent.type(screen.getByLabelText("External activity title"), "Draft preserved");
  changeLanguage("vi");
  expect(document.cookie).toContain("locale=vi");
  expect(screen.getByRole("heading", { name: "Đề nghị công nhận hoạt động" })).toBeInTheDocument();
  expect(screen.getByLabelText("Tên hoạt động bên ngoài")).toHaveValue("Draft preserved");
});

it("keeps the draft editable while required providers are unavailable", async () => {
  const { filing } = createRecognitionFixtures({ unavailable: true });
  server.use(...filing);
  render(<RecognitionForm />);
  expect(await screen.findByText("Required information is unavailable. Try again.")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("External activity title"), { target: { value: "Continue drafting" } });
  expect(screen.getByLabelText("External activity title")).toHaveValue("Continue drafting");
  expect(screen.getByRole("button", { name: "Review request" })).toBeDisabled();
});

it("switches Handbook rule text in a prepared Recognition confirmation without changing the submission", async () => {
  const { filing } = createRecognitionFixtures();
  server.use(...filing);
  const rule={policyKey:"hcmus-1028-2020-handbook-v1",ruleKey:"3.5.participation"};
  const options=vi.spyOn(requestsApi,"options").mockResolvedValue({
    type:"external_recognition",availability:"ready",blockerCodes:[],nextCursor:null,contextToken:"fixture-context",
    semesters:[{id:"20261",label:"Term"}],categories:[{id:"community",label:"Community service"}],
    ruleChoices:[{rule,semesterId:"20261",label:"Fallback",display:{
      en:{label:"Community event",description:null},vi:{label:"Hoạt động cộng đồng",description:null},
    }}],
  });
  const submit=vi.spyOn(requestsApi,"submit").mockImplementation(async () => {
    throw new Error("Submission captured");
  });
  try {
    render(<RecognitionForm />);
    await fill();
    await pickCriterion(screen,"Suggested criterion",rule.ruleKey);
    expect(screen.getByLabelText("Suggested criterion")).toHaveTextContent("3.5 – Community event");
    await userEvent.upload(screen.getByLabelText("Evidence"),pdf());
    await userEvent.click(screen.getByRole("button",{name:"Review request"}));
    const dialog=await screen.findByRole("dialog");
    expect(within(dialog).getByText("Community event")).toBeVisible();
    changeLanguage("vi");
    expect(within(dialog).getByText("Hoạt động cộng đồng")).toBeVisible();
    changeLanguage("en");
    await userEvent.click(within(dialog).getByRole("button",{name:"Confirm submission"}));
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({proposedRule:rule,
      subject:"External workshop",contextToken:"fixture-context"}),expect.any(String));
  } finally {
    options.mockRestore();
    submit.mockRestore();
  }
});
