# Team Reflective Report
**Workers:** Phan Minh Khôi  
**Reviewers:** Nguyễn Văn Tĩnh, Quách Thiên Lạc, Nguyễn Khang Thịnh

## 1. Team Experience

**Team and work division.** Our team has six members: Phan Minh Khoi, Quach Thien Lac, Nguyen Khang Thinh, Pham Van Trang, Nguyen Van Tinh, and Tran Ton Minh Ky. Before PA1, we assigned roles to each member. Our cohort was small, so each person ended up holding several roles. We then noticed a problem. Dividing work by role gave some members a heavy workload in one PA and a light workload in the next. So in the early PAs, the team lost some of its workforce. We changed to dividing work by the app's functionalities. This spread the workload more evenly across all PAs.

**What went well.** Our cooperation was very strong. We checked each other's work, reviewed code, and left comments on both Discord and GitHub. When a member was unsure about something, the others quickly noticed, replied, and offered suggestions. Early in the project, we drafted the UI of the web application quickly. That draft later became the backbone of our final UI. We chat mainly on Discord. We review each other's pull requests on GitHub in a formal tone, and this worked well for us.

**Challenges.** Our main challenges were dividing work fairly and resolving merge conflicts. For the first, we changed from role-based to function-based division, as described above. We also asked our AI assistants to help us split and coordinate tasks so that members' work overlapped less. For merge conflicts, we prefer to solve them ourselves. For harder conflicts, we hold a meeting. When a conflict is large, we ask an AI assistant to help.

**What we would do differently.** Next time, we will first check how many members we really have. Only then will we decide between role-based and function-based work division, so we avoid the uneven workload we saw in the early PAs.

## 2. Spec Kit Experience

**How we used it.** We used every step of GitHub Spec Kit, the open-source toolkit for specification-driven development with AI coding assistants, and skipped none. We used it in all PAs except PA1. In each of those PAs, we started using it when we began designing the system and the database.

**Compared to our usual way.** Before Spec Kit, we prompted the AI to build the feature first, then debugged and fixed the result. With Spec Kit, the AI no longer had to guess our intent, and it implemented features more systematically. We still had to debug, but less often than before. We only had to fix or rewrite a feature a few times.

**Benefits.** The biggest benefit was less manual debugging. The documents that Spec Kit produced (specification, plan, and tasks) also kept the team aligned. Because everyone worked from the same Spec Kit documents, our database and our UI stayed very consistent across team members. Spec Kit also worked well with our AI assistants. We cannot say for sure that it improved the quality of the AI's code. We never ran a proper comparison before and after adopting it, so we have no evidence either way.

**Limitations.** Writing the Spec Kit documents used a lot of tokens. When requirements changed, the documents had to be updated too, which cost tokens a second time. The AI agent updated the Spec Kit documents automatically when something changed, but this added to the token cost.

**Would we use it again?** Yes. We would use Spec Kit again for specification-driven projects and for large projects. Next time, we want the Spec Kit documents to better reflect the team's consensus on each functionality, and we want to use fewer tokens on the documents.

## 3. AI Tools Usage

**How we used AI.** From the end of PA3 through PA5, our team used AI coding assistants for almost every kind of task. We used Claude, Claude Code, Codex, and Figma Make. The one exception was the documents that had to be finalized before other work could start, which we wrote ourselves.

**What worked well.** The most effective use was debugging. We especially relied on our AI assistants to resolve large merge conflicts. So far, no conflict that the AI helped us merge has come back afterward. Spec Kit also made the AI more useful. It drafted tests for us and could generate test files and run them. After each implementation, we still ran the system ourselves to confirm that the feature worked as we intended.

**Limitations.** The AI assistants hallucinated, and they lost memory and context. When the AI lost context, we had to remind it of what it had forgotten. We had mistakes that cost us time, but it was not serious, and it came from our own poor prompting. Next time, we will write more specific prompts.

**Uneven access inside the team.** Not every member used AI in the same way. Some members did not use AI at all. Others used a free tier or an older model, so the coding ability of each person's assistant was different. Sometimes members with better agents had to re-check and fix work that was done poorly. We also often hit rate limits, and we had to save tokens for other courses. One teammate reached the monthly limit and had to do some work by hand for a while.

## 4. SDLC Feedback

**1. Shorten PA1 to PA3 and give the time to PA4 and PA5.** The first few PAs, from PA1 to PA3, were fairly relaxing for our team. PA4 and PA5 are the implementation PAs, and they were much harder. We suggest reducing the time for PA1 to PA3 and adding it to the later PAs, so teams have more time to build and test the system.

**2. Leave time to fix bugs before the demonstration.** PA4 and PA5 were the heaviest PAs for us, because they require many demonstrations. We usually test a feature only after we see it working, so sometimes the system had bugs and could not run during the demonstration. More time in the implementation PAs, as suggested above, would let us test and fix bugs before demonstrating.

**3. Recommend real-world tools, and check that students can use them.** We suggest the course recommend more tools, such as where to host the server, the database, and the front end. It could also recommend tools that real companies use to reduce manual work, such as GitHub Workflow. The course should check that these tools are available to students, for example in our country and with our payment options.

**4. Reduce the effort of the weekly AI report.** We have no problem listing what we use AI agents for. Thought we do not understand why we must also log what we asked them every PA. This took a lot of our time, and there is no effective tool for exporting chats. We have to copy them by hand. We suggest asking for just a summary of how AI was used, instead of the full chat logs.

**5. Be clearer with point deductions criteria.** For the most part, we were fine with the feedback and the grading. But in one PA, we lost points because our diagram was too long. The diagram is large by nature. We tried our best to fit it on the page and could not make it smaller. And the PA didn't mention that overflowing diagrams gets points reduction. The diagram is not messy, it is just big. We think deducting points for this trivial problem was not fair. We suggest that the PA should be clearer on the points reduction criteria, as we had no idea this was a problem until we got points reduction.

## 5. Individual contributions

### Quach Thien Lac
> I mainly handle the data side of the project: my responsibilities include delineating business requirements, implementing the database schema, and seeding it with accurate data. Aside from that, I'm also responsible for hosting the app using Render, Vercel, and Supabase. Regarding documentation, write guides for teammates on how to integrate Spec Kit and Vercel into daily development workflow and contributed parts of the Vision Document as well. From the latter half of sprint 3 to the end of the project, I assume the position of Scrum Master. Throughout the project, I gain technical skills regarding spec-driven development, hosting services, and building database in PostgreSQL. I also gain teamworking skills, specifically how to facilitate discussions and manage task and deadlines. 

### Pham Van Trang
> In this project, I contributed to developing the requirements,implementing the Participation and Training Score Management and Request Management functional groups, improving some parts of the UI, and testing the system. I learned how to turn general requirements into clear business rules and detailed use cases. I also improved my problem-solving skills by identifying edge cases, fixing inconsistencies, and understanding how changes in one part could affect other parts of the system. Through implementation and testing, I gained more experience with data validation, database transactions, and maintaining data accuracy. Overall, this project helped me understand the importance of clear requirements, careful testing, and teamwork in software development.

### Nguyen Khang Thinh
> I mainly contributed to frontend development and full-stack features in myHCMUS. My work covered Admin functions such as user management, system configuration, reports, and permissions. I also developed Manager features (UC-18 to UC-20), including activity management, rich-text editing, file import/export, announcements, and reports. For students, I worked on activity discovery, activity details and improved the UI. Through this project, I learned the importance of spec-driven development, especially defining specifications and updating OpenAPI before coding. I also improved my teamwork skills by respecting task boundaries, keeping changes focused, and collaborating through feature branches and pull requests.

### Phan Minh Khoi
> In this project, my main contribution is implementing AI assistant, building RAG system and reviewing my friend's UI/UX design and raises issues. I also worked on the full-stack "Activities Registration" functionalities (UC-10 - UC-14) and helped in tasks planning. Through this project, I have improved my project management skills and be more skillful in using Github and Github Spec Kit. I also learned how to design the AI assistant system to be more agentic and secure. In soft skills, I have improved my communication, teamwork skills and computational thinking. Overall, this project helped me realise the importance of specifications, clear requirements and communication in SLDC.

### Nguyen Van Tinh
> In this project, I mainly contributed to frontend development and full-stack implementation, particularly the Profile Management (UC-03), Calendar Management (UC-15, UC-16), and Notification Management (UC-17) functional groups. At the beginning, I faced some difficulties adapting to collaborative development, especially in following conventions for commit messages, file naming, and variable naming, as these were different from my previous working habits. Before taking this course, I usually developed applications without following a specific software development process. I tended to implement features as soon as I came up with ideas, which often led to repeated refactoring and unnecessary time consumption. Through this course, I gained a better understanding of the importance of following a structured software development process. I realized that successful software development is not simply about writing code, but also about carefully analyzing requirements and preparing clear, detailed specifications before implementation. Furthermore, I became familiar with Spec Kit, which helped me adopt a spec-driven development approach, making the implementation process more organized and improving collaboration with my teammates. Overall, this project has changed the way I approach software development and helped me develop better coding practices, teamwork skills, and a more systematic working mindset.

### Tran Ton Minh Ky
> In this project, I springboarded the development process, established a workflow among team members, contributed to the documentations and software architecture, and implemented a few minor features of the application. Throughout the project, I learned common software design patterns and architectures, the logic behind them, and how to incorporate those into my own practical uses. Via countless consideration and rumination, I managed to learn how software is engineered and the difficulty behind every engineering decision. In addition, I explored new technology for web development and experimented with state-of-the-art frameworks to develop an intuition on framework usage.