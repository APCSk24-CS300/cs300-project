import en from "@/messages/en.json";
import type { Messages } from "@/i18n/messages";

/**
 * Structure of the About page; the words are in the `about` catalogue. Team names and roles come from
 * docs/management/team-contract.md; student numbers and phone numbers in that file are deliberately not published.
 */
const AUDIENCES = ["student", "manager", "administrator"] as const;
const FEATURES = ["activities", "registration", "scores", "services", "assistant", "administration"] as const;
const MEMBERS = [
  { name: "Trần Tôn Minh Kỳ", role: "projectManager" },
  { name: "Quách Thiên Lạc", role: "databaseDeveloper" },
  { name: "Nguyễn Khang Thịnh", role: "uiUxManager" },
  { name: "Phạm Vân Trang", role: "tester" },
  { name: "Phan Minh Khôi", role: "backendDeveloper" },
  { name: "Nguyễn Văn Tĩnh", role: "uiUxDesigner" },
] as const;
const PRODUCTS = { client: "Next.js", server: "Express", database: "PostgreSQL" } as const;
const BUILD = ["client", "server", "database", "speckit", "contract"] as const;

export function buildAboutContent(about: Messages["about"]) {
  const { purpose, features, team, build } = about;
  return {
    title: about.title,
    lead: about.lead,
    purpose: { heading: purpose.heading, text: purpose.text, audiences: AUDIENCES.map((id) => ({ id, ...purpose.audiences[id] })) },
    features: { heading: features.heading, items: FEATURES.map((id) => ({ id, ...features.items[id] })) },
    team: { heading: team.heading, text: team.text, members: MEMBERS.map(({ name, role }) => ({ name, role: team.roles[role] })) },
    build: {
      heading: build.heading,
      items: BUILD.map((id) =>
        id === "speckit" || id === "contract" ? { id, ...build.items[id] } : { id, title: PRODUCTS[id], ...build.items[id] },
      ),
    },
  };
}

/** English wording, for tests and other code outside rendering. */
export const ABOUT_CONTENT = buildAboutContent(en.about);
