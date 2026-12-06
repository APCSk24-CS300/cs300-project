/**
 * Text of the About page. Team names and roles come from docs/management/team-contract.md;
 * student numbers and phone numbers in that file are deliberately not published.
 */
export const ABOUT_CONTENT = {
  title: "About myHCMUS",
  lead: "A web platform for extracurricular activities and training scores at the University of Science, VNU-HCM.",
  purpose: {
    heading: "What it is for",
    text: "myHCMUS brings activities, registrations and university links together, so students can find what to join and staff spend less time on paperwork.",
    audiences: [
      { id: "student", title: "Students", text: "Discover activities, register for them and follow their own participation." },
      { id: "manager", title: "Managers", text: "Publish activities, handle registrations, record results and read reports." },
      { id: "administrator", title: "Administrators", text: "Manage accounts, permissions, configuration and the audit trail." },
    ],
  },
  features: {
    heading: "Key features",
    items: [
      { id: "activities", title: "Activities", text: "Browse and manage extracurricular activities, with announcements and attachments." },
      { id: "registration", title: "Registration", text: "Students register online and managers review the requests." },
      { id: "scores", title: "Training scores", text: "Criteria and reporting exist for staff; the student training score screen is planned." },
      { id: "services", title: "University services", text: "One page of links to the university's online services." },
      { id: "assistant", title: "AI Student Assistant", text: "Ask about activities and get suggestions." },
      { id: "administration", title: "Administration", text: "Accounts, roles, organization managers, settings, reports and audit logs." },
    ],
  },
  team: {
    heading: "The team",
    text: "Group 1, course CS300 Introduction to Software Engineering, University of Science, VNU-HCM.",
    members: [
      { name: "Trần Tôn Minh Kỳ", role: "Project Manager" },
      { name: "Quách Thiên Lạc", role: "Database Developer" },
      { name: "Nguyễn Khang Thịnh", role: "UI/UX Manager" },
      { name: "Phạm Vân Trang", role: "Tester" },
      { name: "Phan Minh Khôi", role: "Backend Developer" },
      { name: "Nguyễn Văn Tĩnh", role: "UI/UX Designer" },
    ],
  },
  build: {
    heading: "How we build it",
    items: [
      { id: "client", title: "Next.js", text: "The web interface." },
      { id: "server", title: "Express", text: "The server and its programming interface." },
      { id: "database", title: "PostgreSQL", text: "The database." },
      { id: "speckit", title: "Spec Kit workflow", text: "Each feature is specified, planned and broken into tasks before it is built." },
      { id: "contract", title: "Contract-first API", text: "The interface contract changes first, then the server, then the client." },
    ],
  },
} as const;
