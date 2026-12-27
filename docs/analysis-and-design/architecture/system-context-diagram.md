# System Context Diagram

**Project:** myHCMUS — Extracurricular Activity and Training-Score Management System  
**Worker**: Phạm Vân Trang  
**Reviewer**: Quách Thiên Lạc   
**Editor**: Phạm Vân Trang

## 1. Purpose and Scope

The System Context Diagram presents myHCMUS as a single software system, identifies the people who use it, and shows relevant external systems and their relationships with myHCMUS. The diagram describes the system boundary rather than the internal frontend, backend, database, or deployment structure. 

myHCMUS is a standalone web-based platform for students, activity managers, and university administrators at VNU-HCM University of Science. It centralizes activity discovery and registration, activity organization, participation and training-score management, calendars, notifications, scheduled activity and verification reminders, student requests and appeals, reporting, and AI-assisted support.

## 2. System Context Diagram

```mermaid
flowchart LR
    visitor["<b>Public Visitor</b><br/>[Person]<br/>Unauthenticated visitor"]
    student["<b>Student</b><br/>[Person]<br/>Participates in extracurricular activities"]
    manager["<b>Activity Manager</b><br/>[Person]<br/>Manages authorized activities and scoring tasks"]
    admin["<b>University Administrator</b><br/>[Person]<br/>Oversees system administration"]

    system["<b>myHCMUS</b><br/>[Software System]<br/>Manages activities, participation and training scores;<br/>provides notifications, automatic reminders<br/>and AI-assisted support"]

    email["<b>External Email Service</b><br/>[External Software System: Resend]<br/>Provides transactional email delivery"]
    ai["<b>External AI API</b><br/>[External Software System: Google Gemini]<br/>Provides AI generation and embeddings"]
    university["<b>University Services</b><br/>[External Linked Websites]<br/>Moodle, Student Portal, Tuition Payment, etc."]

    visitor -->|"Views public information"| system
    student -->|"Discovers and registers for activities;<br/>views calendar and scores; submits requests;<br/>receives notifications and uses AI assistance"| system
    manager -->|"Manages activities, attendance and scores;<br/>reviews requests and reports;<br/>receives notifications and uses AI assistance"| system
    admin -->|"Manages accounts, permissions and configuration;<br/>reviews system reports"| system

    system -->|"Requests delivery of registration confirmations<br/>and three-day activity reminders"| email
    system -->|"Requests AI responses and embeddings"| ai
    system -.->|"Provides navigation links only"| university

    classDef person fill:#E8F1FD,stroke:#2864A0,color:#18385B,stroke-width:1.5px;
    classDef internal fill:#176B91,stroke:#104D68,color:#FFFFFF,stroke-width:2px;
    classDef external fill:#EDF0F2,stroke:#64748B,color:#263445,stroke-width:1.5px;
    class visitor,student,manager,admin person;
    class system internal;
    class email,ai,university external;
```

**Diagram legend:** Light-blue boxes represent people; the dark-blue box represents the complete myHCMUS software system; grey boxes represent external systems or websites. Solid arrows represent user interactions or implemented integration paths. The dashed arrow represents navigation-only links with no application-level data exchange. External AI and email delivery depend on runtime configuration and provider availability.


## 3. Explanation of the Diagram

### 3.1 People

- **Public Visitor:** Can access public information, such as the landing page, before signing in. This is an unauthenticated interaction, not an additional account role.
- **Student:** Discovers and follows activities, manages registrations and waiting-list entries, views the personal calendar, participation history and training scores, submits recognition requests and appeals, receives notifications and reminders, and uses AI assistance for recommendations and information.
- **Activity Manager:** Manages activities, announcements, registrations, attendance, participation verification, and authorized scoring tasks, with AI assistance for selecting training-score criteria. Managers review assigned requests and scoped reports, and receive relevant notifications, verification deadline reminders, and overdue notices. Student Affairs Office Managers are a scoped specialization of Activity Manager, not a separate account role; authorized staff can manage non-activity scores and review faculty-scoped requests.
- **University Administrator:** Manages accounts, roles and permissions, academic and organizational reference data, scoring configuration, activity categories, service links and authorized system-wide reports and audit information.


### 3.2 External Systems

**External Email Service (Resend).** myHCMUS integrates directly with Resend to deliver registration confirmation emails and three-day activity reminders to eligible students. Other email notifications can be delivered through a configurable external webhook. Internal scheduling mechanisms automatically generate activity reminders within the next 72 hours, as well as participation verification deadline reminders and overdue notices for Activity Managers. Email delivery is processed asynchronously by a background worker and depends on notification preferences, runtime configuration, and provider availability.

**External AI API (Google Gemini).** myHCMUS requests model-generated responses and embeddings for AI-assisted activity recommendations, information and policy retrieval, and authorized Activity Manager assistance in selecting appropriate training-score criteria. 

**University Services.** The University Services Hub presents configurable links to university websites. The user's browser navigates to the selected external site. myHCMUS does not authenticate users to those sites, synchronize data with them, or access official university databases through the hub.



