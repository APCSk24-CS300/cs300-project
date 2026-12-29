---
purpose: To document the navigation flows and user interactions in myHCMUS system.
scope: Cover the navigation flows of public pages and authenticated pages, including the role-based navigations for different roles.
target users: University students and staff at VNU-HCMUS.
user's role: Student, Manager and Administrator
---

# Table of Contents

- [1. Global Navigation Flow](#1-global-navigation-flow)
  - [1.1 Entry Point](#11-entry-point)
  - [1.2 Public Navigation](#12-public-navigation)
  - [1.3 Authentication Navigation](#13-authentication-navigation)
  - [1.4 Role-Based Direction](#14-role-based-direction)
  - [1.5 Authenticated Navigation](#15-authenticated-navigation)

- [2. Public User Flow](#2-public-user-flow)
  - [2.1 Landing Page Flow](#21-landing-page-flow)
  - [2.2 Login Page Flow](#22-login-page-flow)
  - [2.3 Session and Password Change Flow](#23-session-and-password-change-flow)
  - [2.4 Help / Guide Flow](#24-help--guide-flow)

- [3. Authenticated User Flow](#3-authenticated-user-flow)
  - [3.1 Student Flow](#31-student-flow)
    - [3.1.1 Student Dashboard](#311-student-dashboard)
    - [3.1.2 Activities](#312-activities)
    - [3.1.3 My Registrations](#313-my-registrations)
    - [3.1.4 Participation History and Training Scores](#314-participation-history-and-training-scores)
    - [3.1.5 Requests and Appeals](#315-requests-and-appeals)
    - [3.1.6 Calendar](#316-calendar)
    - [3.1.7 AI Student Assistant](#317-ai-student-assistant)
    - [3.1.8 University Services](#318-university-services)
    - [3.1.9 Profile and Settings](#319-profile-and-settings)
    - [3.1.10 Notifications](#3110-notifications)
    - [3.1.11 Student Flow Overview](#3111-student-flow-overview)

  - [3.2 Manager Flow](#32-manager-flow)
    - [3.2.1 Manager Dashboard](#321-manager-dashboard)
    - [3.2.2 Activity Management](#322-activity-management)
    - [3.2.3 Registration Management](#323-registration-management)
    - [3.2.4 Attendance and Results](#324-attendance-and-results)
    - [3.2.5 Non-Activity Training Scores](#325-non-activity-training-scores)
    - [3.2.6 Appeals](#326-appeals)
    - [3.2.7 Reports](#327-reports)
    - [3.2.8 Profile and Settings](#328-profile-and-settings)
    - [3.2.9 Manager Flow Overview](#329-manager-flow-overview)

  - [3.3 Administrator Flow](#33-administrator-flow)
    - [3.3.1 Administrator Dashboard](#331-administrator-dashboard)
    - [3.3.2 User Management](#332-user-management)
    - [3.3.3 Organizations, Calendars and Locations](#333-organizations-calendars-and-locations)
    - [3.3.4 System Configuration](#334-system-configuration)
    - [3.3.5 University Services](#335-university-services)
    - [3.3.6 Reports and Analytics](#336-reports-and-analytics)
    - [3.3.7 Audit Logs](#337-audit-logs)
    - [3.3.8 Profile and Settings](#338-profile-and-settings)
    - [3.3.9 Admin Flow Overview](#339-admin-flow-overview)

# 1. Global Navigation Flow

## 1.1 Entry Point

Users can access myHCMUS via website url

- Unauthenticated users are directed at the [Landing Page](./pages/common.md#landing-page)
- Authenticated users are directed to role-based Dashboard ([Student Dashboard](./pages/student.md#dashboard), [Manager Dashboard](./pages/manager.md#dashboard), [Admin Dashboard](./pages/admin.md#dashboard))
- Users logging out their account are linked back to [Landing Page](./pages/common.md#landing-page)

## 1.2 Public Navigation

Unauthenticated users can access the following pages:

- **[Landing Page](./pages/common.md#landing-page)**: The first sight of myHCMUS, including the introduction, key highlights.
- **[Login Page](./pages/common.md#login-page)**: Allow users to authenticate.
- **[Public Activity Detail](./pages/common.md#public-activity-detail)** and **[About](./pages/common.md#about)**: Read-only activity information and project information.
- **[Help/Guide Page](./pages/common.md#help--guide)**: Instructions and most frequent questions.

## 1.3 Authentication Navigation

1. Users open [Login Page](./pages/common.md#login-page).
2. Users enter account credentials
3. System validates the credentials.
4. If authentication succeeds, system identifies the user's role. If the account must change its password, the user is first sent to [Change Password](./pages/common.md#change-password).
5. If authentication fails (invalid credentials or a disabled account), the system displays the error message and the user can retry.

There is no self-service Forgot/Reset Password flow. An administrator issues a temporary password, and the user must change it at the next login.

## 1.4 Role-Based Direction

After the authentication succeeds and identifies the user's role, redirect to the specific Dashboard for their assigned role.

- **Student**: [Student Dashboard](./pages/student.md#dashboard).
- **Manager**: [Manager Dashboard](./pages/manager.md#dashboard).
- **Administrator**: [Admin Dashboard](./pages/admin.md#dashboard).

## 1.5 Authenticated Navigation

Authenticated users can access with role-based pages on the sidebar navigation:

- **Student**: [Dashboard](./pages/student.md#dashboard), [Activities](./pages/student.md#activities), [Training Scores](./pages/student.md#training-scores), [My Registrations](./pages/student.md#my-registrations), [Participation History](./pages/student.md#participation-history), [Requests](./pages/student.md#requests), [Notifications](./pages/common.md#notifications), [Calendar](./pages/student.md#calendar), [AI Student Assistant](./pages/student.md#ai-student-assistant), [University Services](./pages/student.md#university-services), [Profile](./pages/common.md#profile), [Settings](./pages/common.md#settings).
- **Manager**: [Dashboard](./pages/manager.md#dashboard), [Activities](./pages/manager.md#activity-management) (Activity Discovery, Activity Management, Reports), [Registration Management](./pages/manager.md#registration-management), [Notifications](./pages/common.md#notifications), [Attendance and Results](./pages/manager.md#attendance-and-results), [Non-Activity Training Scores](./pages/manager.md#non-activity-training-scores) (only with the `score.submit` permission), [Appeals](./pages/manager.md#appeals), [University Services](./pages/student.md#university-services), [Profile](./pages/common.md#profile), [Settings](./pages/common.md#settings).
- **Administrator**: [Dashboard](./pages/admin.md#dashboard), [User Management](./pages/admin.md#user-management), [Organizations](./pages/admin.md#organizations), [Programs and Calendars](./pages/admin.md#programs-and-calendars), [Locations](./pages/admin.md#locations), [Activity Categories](./pages/admin.md#activity-categories) (coming soon), [System Configuration](./pages/admin.md#system-configuration), [Reports and Analytics](./pages/admin.md#reports-and-analytics), [Audit Logs](./pages/admin.md#audit-logs), [University Services](./pages/student.md#university-services), [Profile](./pages/common.md#profile), [Settings](./pages/common.md#settings).

Opening another role's area redirects to the [Forbidden](./pages/common.md#forbidden) page.

## 1.6 Global Flow Overview

```mermaid
flowchart TD
    openWebsite[Open myHCMUS Website] --> authenticated{Authenticated?}

    subgraph publicPages["Public Pages"]
        landingPage[Landing Page]
        loginPage[Login Page]
        helpGuide[Help / Guide]
    end

    subgraph authenticatedPages["Authenticated Pages"]
        studentDashboard[Student Dashboard]
        managerDashboard[Manager Dashboard]
        adminDashboard[Admin Dashboard]
        roleNavigation[Role-specific Navigations]
    end

    authenticated -->|No| landingPage

    landingPage --> loginPage
    landingPage --> helpGuide

    loginPage --> credentialsValid{Credentials Valid?}
    credentialsValid -->|No| displayError[Display Error]
    displayError --> loginPage
    credentialsValid -->|Yes| mustChange{Must change password?}
    mustChange -->|Yes| changePassword[Change Password]
    changePassword --> userRole{User Role}
    mustChange -->|No| userRole

    authenticated -->|Yes| userRole

    userRole -->|Student| studentDashboard
    userRole -->|Manager| managerDashboard
    userRole -->|Administrator| adminDashboard

    studentDashboard --> roleNavigation
    managerDashboard --> roleNavigation
    adminDashboard --> roleNavigation

    roleNavigation --> logout[Logout]
    logout --> landingPage
```


# 2. Public User Flow

## 2.1 Landing Page Flow

**Page Description:** [Landing Page](./pages/common.md#landing-page)

**Actor:** Guest (Unauthenticated users)

### Main Flow

```mermaid
flowchart TD
    openWebsite[Open myHCMUS Website] --> landingPage[Landing Page]

    landingPage --> featuredActivity[Featured Activity]
    landingPage --> helpGuide[Help / Guide Page]
    landingPage --> loginPage[Login Page]
    landingPage --> universityServices[University Services]

    featuredActivity --> activityDetails[Activity Details]
    universityServices --> externalUniversityServices[External University Services]
```

1. User opens the myHCMUS website.
2. System displays the [Landing Page](./pages/common.md#landing-page).
3. User can:
   - Navigate to the featured activity details.
   - Navigate to the [Help /Guide Page](./pages/common.md#help--guide).
   - Navigate to the  [Login Page](./pages/common.md#login-page).
   - Access available university services.

### Exit Points
- [Login Page](./pages/common.md#login-page)
- [Help / Guide Page](./pages/common.md#help--guide)
- Activity Details
- External University Services

## 2.2 Login Page Flow

**Page Description**: [Login Page](./pages/common.md#login-page)

**Actor:** Guest (Unauthenticated users)

### Main Flow
```mermaid
flowchart TD
    loginPage[Login Page] --> enterCredentials[Enter Credentials]
    
    enterCredentials --> submitLogin[Submit Login]
    submitLogin --> credentialsValid{Credentials Valid?}

    credentialsValid -->|Yes| mustChange{Must change password?}
    mustChange -->|Yes| changePassword[Change Password]
    changePassword --> userRole{User Role}
    mustChange -->|No| userRole
    credentialsValid -->|No| displayError[Display Error]
    displayError --> enterCredentials

    userRole -->|Student| studentDashboard[Student Dashboard]
    userRole -->|Manager| managerDashboard[Manager Dashboard]
    userRole -->|Administrator| adminDashboard[Admin Dashboard]

    loginPage --> landingPage[Landing Page]
```

1. User opens the [Login Page](./pages/common.md#login-page).
2. User enters account credentials.
3. User submits the login form.
4. System validates the credentials.
5. If authentication succeeds, system identifies the user's role and keeps the session token (valid for 1 hour).
6. If the account must change its password, the system sends the user to [Change Password](./pages/common.md#change-password) first.
7. Otherwise the system redirects the user to the `redirectTo` page, when one was given and is safe, or to the Dashboard of their role.
8. If authentication fails, system displays an error message and allows the user to retry.
9. User can go back to the [Landing Page](./pages/common.md#landing-page).

### Exit Points
- [Student Dashboard](./pages/student.md#dashboard)
- [Manager Dashboard](./pages/manager.md#dashboard)
- [Admin Dashboard](./pages/admin.md#dashboard)
- [Change Password](./pages/common.md#change-password)
- [Landing Page](./pages/common.md#landing-page)


## 2.3 Session and Password Change Flow

**Page Description:** [Change Password](./pages/common.md#change-password)

**Actor:** Any signed-in user

There is no Forgot Password or Reset Password page. An administrator issues a temporary password, and the account is flagged to change it.

```mermaid
flowchart TD
    signedIn[Signed-in user] --> mustChange{Must change password?}
    mustChange -->|Yes| changePassword[Change Password]
    changePassword --> submit[Submit current and new password]
    submit --> valid{Valid?}
    valid -->|No| changePassword
    valid -->|Yes| dashboard[Role Dashboard]
    mustChange -->|No| dashboard

    dashboard --> expired{Session expired or token rejected?}
    expired -->|Yes| login[Login Page with redirectTo]
    expired -->|No| dashboard
```

1. While the password change is pending, every protected page redirects to [Change Password](./pages/common.md#change-password).
2. The user enters the current password and a new password of at least 8 characters.
3. After a successful change the user continues to their Dashboard.
4. The session token lasts 1 hour and is not refreshed. When it expires, or the account is disabled, the next request fails and the user is sent to [Login](./pages/common.md#login-page) with `redirectTo` set to the page they were on.

## 2.4 Help / Guide Flow

**Page Description:** [Help / Guide](./pages/common.md#help--guide)

**Actor:** Any user (the help pages are public)

### Main Flow
```mermaid
flowchart TD
    helpGuidePage[Help / Guide Page] --> browseGuide[Browse Guide]
    browseGuide --> selectTopic[Select Topic]
    selectTopic --> viewGuideFAQ[View Guide / FAQ]

    helpGuidePage --> loginPage[Login Page]
    helpGuidePage --> landingPage[Landing Page]
```
1. User opens the [Help / Guide Page](./pages/common.md#help--guide) (getting started, activities, training score, FAQ).
2. System displays available guides and frequently asked questions.
3. User selects a topic.
4. System displays the corresponding guide or FAQ.
5. User can navigate to the [Login Page](./pages/common.md#login-page).
6. User can return to the [Landing Page](./pages/common.md#landing-page).

### Exit Point
- [Landing Page](./pages/common.md#landing-page)
- [Login Page](./pages/common.md#login-page)

## 2.6 Public User Flow Overview

```mermaid
flowchart TD
    landingPage[Landing Page]

    landingPage --> loginPage[Login Page]
    landingPage --> helpGuidePage[Help / Guide Page]
    landingPage --> featuredActivity[Featured Activity]
    landingPage --> externalUniversityServices[External University Services]

    featuredActivity --> activityDetails[Activity Details]

    loginPage --> credentialsValid{Credentials Valid?}
    credentialsValid -->|No| loginPage
    credentialsValid -->|Yes| userRole{User Role}

    userRole -->|Student| studentDashboard[Student Dashboard]
    userRole -->|Manager| managerDashboard[Manager Dashboard]
    userRole -->|Administrator| adminDashboard[Admin Dashboard]

    helpGuidePage --> landingPage
    helpGuidePage --> loginPage
```

# 3. Authenticated User Flow

## 3.1 Student Flow

### 3.1.1 Student Dashboard

**Page Description:** [Student Dashboard](./pages/student.md#dashboard)

**Actor:** Student

#### Main Flow
```mermaid
flowchart TD
    dashboard[Student Dashboard] --> viewOverview[View Dashboard Overview]
    viewOverview --> upcomingActivities[View Upcoming Activities]
    viewOverview --> registrationSummary[View Registration Summary]
    viewOverview --> scoreSummary[View Training Score Summary]

    upcomingActivities --> activityDetails[Activity Details]
    registrationSummary --> myRegistrations[My Registrations]
    scoreSummary --> trainingScores[Training Scores]

    dashboard --> activities[Activities]
    dashboard --> calendar[Calendar]
    dashboard --> assistant[AI Student Assistant]
```

1. User opens the [Student Dashboard](./pages/student.md#dashboard).
2. System displays an overview of the student's current activities and information.
3. User can view upcoming activities, registration states, and the training score summary.
4. User can navigate from an upcoming activity to its [Activity Details](./pages/student.md#activities).
5. User can navigate from the registration summary to [My Registrations](./pages/student.md#my-registrations).
6. User can navigate from the training score summary to [Training Scores](./pages/student.md#training-scores).
7. User can navigate directly to [Activities](./pages/student.md#activities), [Calendar](./pages/student.md#calendar), or [AI Student Assistant](./pages/student.md#ai-student-assistant).

#### Exit Points
- [Activity Details](./pages/student.md#activities)
- [Activities](./pages/student.md#activities)
- [My Registrations](./pages/student.md#my-registrations)
- [Training Scores](./pages/student.md#training-scores)
- [Calendar](./pages/student.md#calendar)
- [AI Student Assistant](./pages/student.md#ai-student-assistant)


### 3.1.2 Activities

**Page Description:** [Activities](./pages/student.md#activities)

**Actor:** Student

#### Main Flow

```mermaid
flowchart TD
    activities[Activities Page] --> browseActivities[Browse Activities]
    browseActivities --> filterActivities[Search and Filter Activities]
    filterActivities --> selectActivity[Select Activity]
    selectActivity --> activityDetails[Activity Details]

    activityDetails --> checkEligibility{Eligible to Register?}
    checkEligibility -->|Yes| checkAvailability{Registration Available?}
    checkAvailability -->|Yes| registerActivity[Submit Registration]
    registerActivity --> registrationSuccess[Registration Successful]
    registrationSuccess --> myRegistrations[My Registrations]

    checkEligibility -->|No| eligibilityError[Display Eligibility Message]
    checkAvailability -->|No| availabilityError[Display Registration Unavailable Message]

    eligibilityError --> activityDetails
    availabilityError --> activityDetails

    activities --> myRegistrations
```

1. User opens the [Activities](./pages/student.md#activities) page.
2. System displays available activities.
3. User browses activities or searches and filters activities based on available criteria.
4. User selects an activity to view its [Activity Details](./pages/student.md#activities).
5. System checks whether the student is eligible to register for the activity.
6. If the student is not eligible, the system displays the eligibility requirements or an appropriate message.
7. If the student is eligible, the system checks whether registration is currently available.
8. If registration is unavailable, the system displays an appropriate message.
9. If registration is available, the student selects sessions and submits the registration. Seats are counted per session.
10. System registers the student automatically when a seat is free and displays the result. For a single-session activity with no free seat, the student can join the waiting list.
11. After a successful registration, the student can navigate to [My Registrations](./pages/student.md#my-registrations).

#### Exit Points
- [Activity Details](./pages/student.md#activities)
- [My Registrations](./pages/student.md#my-registrations)
- [Student Dashboard](./pages/student.md#dashboard)

### 3.1.3 My Registrations

**Page Description:** [My Registrations](./pages/student.md#my-registrations)

**Actor:** Student

#### Main Flow

```mermaid
flowchart TD
    myRegistrations[My Registrations] --> viewRegistrations[View Registered Activities]
    viewRegistrations --> selectRegistration[Select a Registration]
    selectRegistration --> registrationDetails[Registration Details]

    registrationDetails --> viewActivity[View Activity Details]
    registrationDetails --> checkCancellation{Cancellation Allowed?}

    checkCancellation -->|Yes| requestCancellation[Request Cancellation]
    requestCancellation --> confirmCancellation{Confirm Cancellation?}
    confirmCancellation -->|Yes| cancelRegistration[Cancel Registration]
    cancelRegistration --> updateStatus[Update Registration Status]
    updateStatus --> myRegistrations

    confirmCancellation -->|No| registrationDetails
    checkCancellation -->|No| cancellationUnavailable[Display Cancellation Unavailable Message]
    cancellationUnavailable --> registrationDetails
```

1. User opens [My Registrations](./pages/student.md#my-registrations).
2. System displays the student's registered activities and their current registration statuses.
3. User selects a registration to view its details.
4. User can navigate to the corresponding [Activity Details](./pages/student.md#activities).
5. System checks whether cancellation is currently allowed: the deadline (72 hours before the start by default, never after the latest session ends) has not passed.
6. If cancellation is unavailable, the system displays an appropriate message.
7. If cancellation is allowed, the student can request cancellation.
8. System asks the student to confirm the cancellation.
9. If the student confirms, the system cancels the registration and updates its status.
10. If the student does not confirm, the system returns to the registration details.
11. User can return to the list of registered activities.


#### Exit Points
- [Activity Details](./pages/student.md#activities)
- [Student Dashboard](./pages/student.md#dashboard)
- [Activities](./pages/student.md#activities)

### 3.1.4 Participation History and Training Scores

**Page Description:** [Participation History](./pages/student.md#participation-history), [Training Scores](./pages/student.md#training-scores)

**Actor:** Student

#### Main Flow

```mermaid
flowchart TD
    history[Participation History] --> viewRecords[View Participation Records]
    viewRecords --> recordDetails[View Record Details]
    recordDetails --> checkDiscrepancy{Discrepancy Found?}
    checkDiscrepancy -->|Yes| newRequest[New Request]
    checkDiscrepancy -->|No| history

    trainingScores[Training Scores] --> viewSummary[View Semester Summary]
    viewSummary --> viewCriteria[View Criteria and Contributions]
    viewCriteria --> checkScore{Score Incorrect?}
    checkScore -->|Yes| newRequest
    checkScore -->|No| trainingScores
```

1. User opens [Participation History](./pages/student.md#participation-history) or [Training Scores](./pages/student.md#training-scores). Training Scores needs the `score.read_own` permission; without it the sidebar keeps a coming-soon placeholder.
2. System displays the participation records by semester, or the semester score summary, criteria and the contributions behind each score.
3. User checks whether the information is correct.
4. If a discrepancy is found, the user files a request (see 3.1.5).

#### Exit Points
- [Requests](./pages/student.md#requests)
- [Student Dashboard](./pages/student.md#dashboard)
- [Activities](./pages/student.md#activities)

### 3.1.5 Requests and Appeals

**Page Description:** [Requests](./pages/student.md#requests)

**Actor:** Student

#### Main Flow

```mermaid
flowchart TD
    requests[My Requests] --> list[View Requests and Status]
    list --> detail[Request Detail]
    detail --> actions{Action allowed?}
    actions -->|Yes| act[Act on the request, e.g. withdraw]
    act --> list
    actions -->|No| list

    requests --> newRequest[New Request]
    newRequest --> fill[Fill form and attach evidence]
    fill --> submit[Submit]
    submit --> list
```

1. User opens [Requests](./pages/student.md#requests) and sees the filed requests with their status.
2. User opens a request to see its review history and the actions its status allows.
3. User files a new activity-recognition request or an appeal about a participation record or score, with evidence attachments.
4. A manager reviews the request (see 3.2.6).

#### Exit Points
- [Participation History](./pages/student.md#participation-history)
- [Student Dashboard](./pages/student.md#dashboard)

### 3.1.6 Calendar

**Page Description:** [Calendar](./pages/student.md#calendar)

**Actor:** Student

#### Main flow

```mermaid
flowchart TD
    calendar[Calendar] --> viewCalendar[View Calendar]
    viewCalendar --> selectPeriod[Select Date or Period]
    selectPeriod --> displayEvents[Display Scheduled Activities]
    displayEvents --> selectEvent[Select an Activity]
    selectEvent --> eventDetails[View Activity Details]

    calendar --> exportIcs[Export iCalendar file]
    calendar --> myRegistrations[My Registrations]
    eventDetails --> myRegistrations
```

1. User opens the [Calendar](./pages/student.md#calendar).
2. System displays the student's scheduled activities.
3. User selects a date or period to view activities within that period.
4. User selects an activity to view its [Activity Details](./pages/student.md#activities).
5. User can export the calendar as an `.ics` file.
6. User can navigate from the calendar to [My Registrations](./pages/student.md#my-registrations).

#### Exit Points
- [Activity Details](./pages/student.md#activities)
- [My Registrations](./pages/student.md#my-registrations)
- [Student Dashboard](./pages/student.md#dashboard)

### 3.1.7 AI Student Assistant

**Page Description:** [AI Student Assistant](./pages/student.md#ai-student-assistant)

**Actor:** Student

#### Main Flow

```mermaid
flowchart TD
    assistant[AI Student Assistant] --> enterQuestion[Enter a Question]
    enterQuestion --> processQuestion[Process Question]
    processQuestion --> responseAvailable{Response Available?}

    responseAvailable -->|Yes| displayResponse[Display Response]
    displayResponse --> proposal{Registration proposed?}
    proposal -->|Yes| confirm[Student confirms in the page]
    proposal -->|No| followUp{Ask Follow-up Question?}
    followUp -->|Yes| enterQuestion
    followUp -->|No| endConversation[End Conversation]

    responseAvailable -->|No| displayError[Display Error or Rate Limit Message]
    displayError --> enterQuestion
```

1. User opens the [AI Student Assistant](./pages/student.md#ai-student-assistant).
2. User asks about activities, their registrations or training score, university policy or the handbook.
3. System answers using its tools (activity search, own registrations, own training score, policy and handbook search) and can show activities or propose registrations.
4. The student confirms a proposed registration; the assistant does not register on its own.
5. If the answer fails or a rate limit applies, the system shows a message and the student can ask again.

### 3.1.8 University Services

**Page Description:** [University Services](./pages/student.md#university-services)

**Actor:** Any signed-in user

#### Main flow

```mermaid
flowchart TD
    universityServices[University Services] --> browseServices[Browse Service Links]
    browseServices --> selectService[Select a Service]
    selectService --> externalService[Open in a new tab]
    externalService --> universityServices
```

1. User opens [University Services](./pages/student.md#university-services).
2. System displays the active service links in the order set by administrators.
3. User selects a link and the service opens in a new tab. myHCMUS shares no data with it.

### 3.1.9 Profile and Settings

**Page Description:** [Profile](./pages/common.md#profile), [Settings](./pages/common.md#settings)

**Actor:** Any signed-in user

#### Main flow

```mermaid
flowchart TD
    profile[Profile] --> viewProfile[View Profile Information]
    viewProfile --> editProfile[Edit Profile]
    editProfile --> validateInformation{Information Valid?}
    validateInformation -->|Yes| saveChanges[Save and show success]
    validateInformation -->|No| displayValidationError[Show validation errors]
    displayValidationError --> editProfile

    viewProfile --> changePassword[Change Password]
    changePassword --> passwordResult{Successful?}
    passwordResult -->|Yes| passwordSuccess[Show success]
    passwordResult -->|No| passwordError[Show error and retry]
    passwordError --> changePassword

    settings[Settings] --> appearance[Theme]
    settings --> language[Language: English / Vietnamese]
    settings --> dateTime[Date and time format]
    settings --> notificationPrefs[Notification preferences]
    settings --> restore[Restore defaults]
```

1. User opens [Profile](./pages/common.md#profile), edits the fields they may change, and saves. Invalid input shows validation errors.
2. User can change their password: current password plus a new one of at least 8 characters.
3. In [Settings](./pages/common.md#settings) the user changes theme, language, date and time format and notification preferences, or restores the defaults.

### 3.1.10 Notifications

**Page Description:** [Notifications](./pages/common.md#notifications)

**Actor:** Student (managers have the same page)

#### Main flow

```mermaid
flowchart TD
    notifications[Notifications] --> viewNotifications[View Notifications]
    viewNotifications --> selectNotification[Select a Notification]
    selectNotification --> relatedContent{Related Page?}
    relatedContent -->|Yes| openRelatedPage[Open Related Page]
    relatedContent -->|No| notifications

    viewNotifications --> markAsRead[Mark as Read]
    markAsRead --> notifications
```

1. User opens [Notifications](./pages/common.md#notifications) and sees notifications with their read state.
2. User opens a notification, which opens the related page when there is one, or marks it as read.

### 3.1.11 Student Flow Overview

```mermaid
flowchart TD
    studentDashboard[Student Dashboard]

    studentDashboard --> activities[Activities]
    studentDashboard --> myRegistrations[My Registrations]
    studentDashboard --> history[Participation History]
    studentDashboard --> trainingScores[Training Scores]
    studentDashboard --> requests[Requests]
    studentDashboard --> calendar[Calendar]
    studentDashboard --> assistant[AI Student Assistant]
    studentDashboard --> universityServices[University Services]
    studentDashboard --> notifications[Notifications]
    studentDashboard --> profile[Profile]
    studentDashboard --> settings[Settings]

    activities --> activityDetails[Activity Details]
    activityDetails --> registrationCheck{Eligible and Registration Available?}
    registrationCheck -->|Yes| submitRegistration[Submit Registration]
    submitRegistration --> myRegistrations
    registrationCheck -->|No| activities

    myRegistrations --> cancellationCheck{Cancellation Allowed?}
    cancellationCheck -->|Yes| cancelRegistration[Cancel Registration]
    cancelRegistration --> myRegistrations
    cancellationCheck -->|No| myRegistrations

    history --> requests
    trainingScores --> requests

    calendar --> activityDetails
    assistant --> activities
    assistant --> myRegistrations

    universityServices --> externalService[External University Service]
    notifications --> relatedContent[Related Page]
```

## 3.2 Manager Flow

The role code is `manager` ("Activity Manager" in the use cases).

### 3.2.1 Manager Dashboard

**Page Description:** [Manager Dashboard](./pages/manager.md#dashboard)

**Actor:** Manager

1. Manager opens the dashboard and sees the activity count, upcoming activities and registration states of their own activities.
2. Manager navigates to Activity Management, Registration Management, Attendance and Results, Appeals or Reports.

### 3.2.2 Activity Management

**Page Description:** [Activity Management](./pages/manager.md#activity-management)

**Actor:** Manager

```mermaid
flowchart TD
    list[Activity list] --> create[Create activity]
    list --> import[Import activities]
    list --> detail[Activity detail]
    create --> detail
    import --> list
    detail --> edit[Edit activity and sessions]
    detail --> publish[Publish]
    detail --> cancel[Cancel activity]
    detail --> announce[Announcements tab]
    edit --> detail
    publish --> detail
```

1. Manager lists, creates or imports activities. Each activity has one or more sessions, and capacity is set per session.
2. Manager edits, publishes or cancels an activity from its detail page.
3. Manager publishes announcements from the Announcements tab (UC-19).
4. Manager can also browse other activities in [Activity Discovery](./pages/manager.md#activity-discovery).

### 3.2.3 Registration Management

**Page Description:** [Registration Management](./pages/manager.md#registration-management)

**Actor:** Manager

```mermaid
flowchart TD
    registrations[Registrations] --> filter[Filter by activity and status]
    filter --> view[View registrations]
    view --> cancel[Cancel a registration]
    view --> export[Export CSV or PDF]
    cancel --> view
```

1. Manager views the registrations of their activities and filters them.
2. Manager cancels a registration when needed.
3. Manager exports the list as CSV or PDF.

Registration is automatic, so there is no review, approve or reject step. Editing or moving a registration is not available.

### 3.2.4 Attendance and Results

**Page Description:** [Attendance and Results](./pages/manager.md#attendance-and-results)

**Actor:** Manager

```mermaid
flowchart TD
    activities[Activities with results] --> activityPage[Activity results]
    activityPage --> session[Session attendance]
    session --> record[Record attendance]
    record --> proposal[Review proposed results]
    proposal --> publish[Publish a results version]
    publish --> activityPage
```

1. Manager opens an activity, then a session, and records attendance.
2. Manager reviews the proposed results and publishes a version. Verification is due 120 hours after completion, with a reminder and overdue notices.

### 3.2.5 Non-Activity Training Scores

**Page Description:** [Non-Activity Training Scores](./pages/manager.md#non-activity-training-scores)

**Actor:** Manager with the `score.submit` permission

1. The menu item appears only with the permission.
2. Manager prepares, previews and submits training-score evidence that does not come from activities (UC-22).

### 3.2.6 Appeals

**Page Description:** [Appeals](./pages/manager.md#appeals)

**Actor:** Manager

```mermaid
flowchart TD
    appeals[Appeals and requests] --> detail[Request detail]
    detail --> decide{Decision}
    decide -->|Resolve| appeals
    decide -->|Reject| appeals
    appeals --> windows[Appeal windows]
    windows --> appeals
```

1. Manager reviews the requests and appeals students file and resolves or rejects them.
2. Manager sets the appeal windows.

### 3.2.7 Reports

**Page Description:** [Reports](./pages/manager.md#reports)

**Actor:** Manager

1. Manager opens the activity reports and views statistics for their activities (UC-20).

### 3.2.8 Profile and Settings

Same as [3.1.9](#319-profile-and-settings). Notifications are the same page as in [3.1.10](#3110-notifications).

### 3.2.9 Manager Flow Overview

```mermaid
flowchart TD
    managerDashboard[Manager Dashboard]

    managerDashboard --> activityManagement[Activity Management]
    managerDashboard --> registrationManagement[Registration Management]
    managerDashboard --> attendanceResults[Attendance and Results]
    managerDashboard --> nonActivity[Non-Activity Training Scores]
    managerDashboard --> appeals[Appeals]
    managerDashboard --> reports[Reports]
    managerDashboard --> notifications[Notifications]
    managerDashboard --> profile[Profile and Settings]

    activityManagement --> activityAction{Activity Action}
    activityAction -->|Create / Import / Edit| activityManagement
    activityAction -->|Publish| registrationManagement
    activityAction -->|Cancel| managerDashboard

    registrationManagement --> registrationAction{Action}
    registrationAction -->|View / Cancel / Export| registrationManagement
    registrationAction -->|Activity done| attendanceResults

    attendanceResults --> attendanceAction{Action}
    attendanceAction -->|Record attendance| attendanceResults
    attendanceAction -->|Publish results| appeals

    appeals --> appealStatus{Appeal Status}
    appealStatus -->|Review| appeals
    appealStatus -->|Resolved| attendanceResults

    reports --> reportAction{Report Action}
    reportAction -->|View| reports

    profile --> managerDashboard
```

## 3.3 Administrator Flow

### 3.3.1 Administrator Dashboard

**Page Description:** [Admin Dashboard](./pages/admin.md#dashboard)

**Actor:** Administrator

1. Administrator opens the dashboard and sees system insights, then navigates to the pages below.

### 3.3.2 User Management

**Page Description:** [User Management](./pages/admin.md#user-management)

**Actor:** Administrator

```mermaid
flowchart TD
    users[User list] --> create[Create user]
    users --> import[Import users]
    users --> detail[User detail]
    detail --> role[Change role]
    detail --> status[Enable / disable account]
    detail --> temp[Issue temporary password]
    temp --> forced[User must change password at next login]
```

1. Administrator creates or imports accounts, and opens an account to review it.
2. Each account has exactly one role: student, manager or administrator.
3. Administrator enables or disables an account, or issues a temporary password (at least 8 characters) that forces a password change.

### 3.3.3 Organizations, Calendars and Locations

**Page Description:** [Organizations](./pages/admin.md#organizations), [Programs and Calendars](./pages/admin.md#programs-and-calendars), [Locations](./pages/admin.md#locations)

**Actor:** Administrator

1. Administrator manages organizations and their managers, programs and the academic calendar, and locations.
2. [Activity Categories](./pages/admin.md#activity-categories) is shown as coming soon.

### 3.3.4 System Configuration

**Page Description:** [System Configuration](./pages/admin.md#system-configuration)

**Actor:** Administrator

1. Administrator reviews and changes the system configuration (UC-30).

### 3.3.5 University Services

**Page Description:** [University Services](./pages/admin.md#university-services)

**Actor:** Administrator

1. Administrator adds, orders and activates the service links shown to all users.

### 3.3.6 Reports and Analytics

**Page Description:** [Reports and Analytics](./pages/admin.md#reports-and-analytics)

**Actor:** Administrator

1. Administrator views system-wide reports (UC-31). The page has no export.

### 3.3.7 Audit Logs

**Page Description:** [Audit Logs](./pages/admin.md#audit-logs)

**Actor:** Administrator

1. Administrator browses the audit records of administrative actions.

### 3.3.8 Profile and Settings

Same as [3.1.9](#319-profile-and-settings).

### 3.3.9 Admin Flow Overview

```mermaid
flowchart TD
    adminDashboard[Admin Dashboard]

    adminDashboard --> userManagement[User Management]
    adminDashboard --> organizations[Organizations]
    adminDashboard --> calendars[Programs and Calendars]
    adminDashboard --> locations[Locations]
    adminDashboard --> configuration[System Configuration]
    adminDashboard --> services[University Services]
    adminDashboard --> reports[Reports and Analytics]
    adminDashboard --> auditLogs[Audit Logs]
    adminDashboard --> profile[Profile and Settings]

    userManagement --> userAction{Action}
    userAction -->|Create / Import / Edit| userManagement
    userAction -->|Disable / Role / Temporary password| userManagement

    profile --> adminDashboard
```
