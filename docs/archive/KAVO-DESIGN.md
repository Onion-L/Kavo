# Kavo's product design approach

This proposal uses the source code `765ea9f` and tests as examples. At that time, only Codex was connected to the real CLI. The examples are fictional, and the color scheme and interaction still need to be tested. [Current support scope](../PRODUCT.md#current-support) · [Seven design cases](PRODUCT-DESIGN-SOURCES.md) · [First version acceptance](../PRODUCT.md) · [Review template](#review-template)

## How should background sessions request approval?

A person is halfway through writing “Analyze Duplicate Requests”. The background task “Fix Empty Headers” requires approval to write the file. At this point, he should first see the sentence he is writing. A quick glance will allow him to locate the session he is working on. Only after switching to that session will he need to check the path, commands, and permissions.

![The ordinary and highlighted states of the same set of conversations. The existing dots have been replaced by menus. The proposal separates the states and menus, retaining the question marks with parentheses and the text that requires approval.](kavo-sidebar.svg)

The [Conversation Row](../../components/workspace/Sidebar.tsx) uses the same 6-pixel dots to distinguish between “Running” and “Approved”. When the menu is hovered or displayed, the menu takes up this space. The ratio between the light-colored and dark-colored dots is calculated based on the [Sidebar Background Color](../../App.tsx) and the sRGB values of the dots. The light-colored dot has a ratio of approximately 2.28∶1, while the orange dot has a ratio of approximately 1.79∶1. The dark-colored dots have ratios of approximately 7.86∶1 and 10.01∶1, respectively. Even if the dark-colored dots are highly noticeable, it’s still important to remember the meaning of these two colors.

Mark the status on the right side of the session row. Use blue `[›]` for execution, amber `[?]` for decisions, and `[!]` for unknown results. Keep the short words next to them; the menu should occupy a separate cell. When collapsing the sidebar, move the “Pending Approval” count to the expansion entrance. Once opened, only the relevant information should be displayed; no additional explanation is required. The trade-off is that long titles will lose some space. Try using two titles with only a slight difference in the end, and if necessary, indent or omit parts of the title.

| Three aspects of the same problem | What aspects are attractive? | When to give up |
| --- | --- | --- |
| Global Popup | Visible immediately | The background can interrupt the current input. There is a conflict with AC-06. Exclude it. |
| Independent To-Do List | It’s convenient to filter when there are many pending requests. | When there are two sessions, it adds an extra layer of processing. First, it is saved as an alternative option. |
| Conversation-side tags, processing at the original location | It is possible to review the previous tool records from the request. | If the collapsed or long lists are repeatedly overlooked, recompare the centralized lists. |

There’s a detail that deserves to be retained. The [Input Area](../../components/workspace/Composer.tsx) and [Approval Section](../../components/workspace/ApprovalBar.tsx) both have the same 26-pixel rounded corners, and they appear alternately at the same position. This helps users naturally learn the phrase “When it’s my turn to make a decision, look here.” This is more memorable than adding a brand logo.

## Choosing between conflicting designs

First, clarify who will be working in what situations, what actions are most frequently repeated, what might cause problems, and what might be sacrificed in order to achieve this. Try applying this to a controversial requirement. If both opposing solutions make sense, then specify the specific criteria for making a choice.

Kavo can start with these three. When conflicts occur, the judgment is made from top to bottom.

| Priority | Decisions that can be made based on this | Observable results |
| --- | --- | --- |
| The target objects are clearly defined | Project decision directory, sessions have drafts and rounds, requests have optional answers. All entries can be verified for accuracy. | Two sessions with the same name are located in different projects. Users can specify which aspects of the system will be changed this time. |
| Maintain the current approach | Changes in the background are retained in the original session. When reading the history, new content is not dragged to the bottom. | Select a Chinese candidate word in A, request approval in B. A can still complete the task, while B has not yet received a response. |
| Usually quiet, except for the exceptions. | The main text occupies the main position. The steps of the successful tool are folded. Explanations that are yet to be decided and results are unknown are retained. | Users can ignore the process, but they can also find outstanding issues and indicate the next steps. |

### Developing a style from references

Before referring to other products, first select an [operational issue](../PRODUCT.md) that needs to be resolved. For example, determine how many steps are required to complete a switch from the Holt record, check whether there are any omissions in the T3 code, and learn from Linear how to compare different pages. Turn off the reference, and create two versions using the same set of Kavo content.

| Direction | Priority Service | Screen and Behavior | Cost |
| --- | --- | --- | --- |
| Running Monitoring Console | At the same time, there are many people who are focused on many tasks | Overview is permanently displayed, tasks are grouped by status, and exceptions are listed at the top | The reading space for a single session has been reduced, and the list may be rearranged according to the status. |
| Development Work Notes | People who read and write for a long time, and take occasional glances at the background | The main text is similar to an article. The tool records locally, the conversation location is stable, and the status is written at the margin of the page. | When a large number of tasks are waiting simultaneously, additional browsing methods are required. |

The first edition emphasizes dual session switching; it is recommended to try the second edition first. If it is observed that most time is spent on finding backlog tasks, then it is better to redo it. **Only when one can articulate what they have given up can they truly define their style.**

First, fix a few details with high recognitionability, and then apply the same principles to different pages.

| Scenario | What do you look for at first glance? | Consistent handling method | Allowable differences |
| --- | --- | --- | --- |
| Switch sessions | Who is waiting for me? | Title, Status, Menu Position Stable | Use time to replace status during idle time |
| Reading and Tools | Conclusions: Where have the changes been made? | Text should be aligned, file paths and commands should be written in equal-width characters. Details should be presented in their original context. | Multiple reads can be merged. If there is a failure, only the summary is retained. A tool failure does not mean the entire round is unsuccessful. |
| Approval and suspension | Object, Action, Consequence | Processed at the bottom of the current session, using the same set of status words | Approval for the actual options, no longer waiting for the final receipt. Completed changes cannot be undone after stopping. |
| Settings and first connection | Which backend can be used? | The status follows the corresponding backend, with the exact next step clearly indicated next to it. | Uninstalled, pending login, connection failed. Guide for installation, login, and re-verification. |
| Breakpoints and Resumption | Final confirmed facts | Keep a record of the missing evidence. | When the result is unknown, please verify the project first. The previous approval has expired, and it will not be reissued automatically. |

### Deriving visual standards from real content

Arrange a Chinese reply, a series of similar file names, and a risky operation side by side. First, use grayscale to determine the reading order, and then introduce colors. Below is a starting point for testing; the values are in terms of desktop logical pixels.

| Decide | The starting point of Kavo | Validation methods |
| --- | --- | --- |
| Font and Density | Following the Geist and system Chinese backtracking, the main text is 14/22, the navigation is 13, and the Geist Mono command is 12.5/18. The two numbers before and after represent the font size and line height. | Use “Failed to parse `src/Üser/Title.tsx`” to check baselines, wrapping, and filenames. The full command can be expanded, selected, and copied. |
| Space and Alignment | Adjacent icons and words: 4–8; Controls in the same group: 8; Controls across groups: 16. The main text, tools, and input fields are all on the same column, with a maximum width of 768 pixels. | Sized down to 800×600, then back to 1512×949. Can a line be deleted after adjusting the group spacing? |
| Shape and Icon | Maintain the 7-line rounded corners, 16 user messages, 26 input and approval borders. The regular icons use the same line style, and the status markers are grouped separately. | Attach all icons next to the real font size. Adjust the size by selecting visible sizes. Make sure the selection, keyboard focus, and running status are distinct from each other. |
| Dynamic Effects and Feedback | During updates, the inline replacement markers are used, and the reading layout only changes when the user expands the details. The final state remains clear even when dynamic effects are reduced. | Continuous output, two consecutive approvals, cutting out and returning again, checking the cursor, scroll position, focus, and the ownership of the request. |
| Copywriting | State the facts in one sentence, and state what can be done in another. Write out the objects that verbs act upon when there are differences in their scope of action. | “Allow once” “Allow this round” “Deny” “Deny and stop” The real options are displayed accordingly. For disconnected connections, it indicates “Connection is disconnected; it’s not possible to confirm whether the data was written. Please check the target file first.” |

The font size and shape are taken from the [Work Area Controls](../../components/workspace/controls.tsx), [Text Body](../../components/workspace/Transcript.tsx), and the input area. The spacing is the recommended starting point for grouping. The form can be set more tightly, but long texts should be separated with line spacing. When judging consistency, first check whether items with the same purpose can be identified.

### Which styles and components can be shared?

The current [general style](../../components/ui/styles.ts) already has classes named after their purpose. The [workspace controls](../../components/workspace/controls.tsx) have a separate set of color mappings, and the specific pages still contain direct color values. It’s best to unify the settings for the most likely to cause conflicts, such as “session state”, to avoid having to rewrite the entire UI at the same time.

| Suggested Use Names | Light / Dark Color Candidates | Applicable Scope |
| --- | --- | --- |
| `text.primary` | `#171717` / `#EDEDED` | Main text and targets that need verification |
| `text.secondary` | `#555555` / `#A1A1A1` | Time, backend, and supplementary instructions |
| `status.running` | `#255A92` / `#79B5F5` | Running markers should never be used to distinguish the currently selected line. |
| `status.attention` | `#904909` / `#FFB964` | Waiting for someone’s judgment, regarding the text and shape |
| `status.unknown` | `#9E3635` / `#FF9D96` | The result cannot be confirmed. It should be marked with `[!]` and include verification suggestions. It cannot be written as "failure". |

The light-colored candidates are arranged as follows: `#F5F5F5`. The ratio for running candidates is 6.52∶1, while the ratio for candidates pending approval is 6.13∶1. Here, we only calculate the plain color values. In reality, factors such as the selected background color, hover state, font, and system rendering also need to be considered. Using the WCAG inspection criteria, the ratio for regular text is 4.5∶1, and for necessary non-textual accessibility markings, it is 3∶1. In addition to color, there must also be a basis for recognition. These are references for desktop evaluation. [Textual contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) · [Non-textual contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) · [Color usage](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html)

1. Components are colored according to their purpose. States and emphasis colors are separated, and the meaning of “approval” remains unchanged when the brand color is changed. For reference on this organizational method, see [Atlassian’s semantic naming examples](https://atlassian.design/foundations/tokens/design-tokens/).
2. Sidebars and approval items can reuse the format “graphical representation + status word + accessible name”. The approval qualifications, request ID, and queue order are still determined by the [session logic](../../components/workspace/codex.ts). Regular buttons do not need to read the session state.
3. When encountering new requirements, first check whether existing components can meet the needs. For the second use case, compare the behavior with examples of failure cases, and add common parts to [UiPreview](../../UiPreview.tsx). For local exceptions, specify the reasons and conditions for re-evaluation. When replacing the old style, identify the call points that can be migrated within the same modification, and list the remaining items. You can refer to [GOV.UK’s two checklists](https://design-system.service.gov.uk/community/contribution-criteria/).
4. Each change is checked and finalized by a single person. During independent development, the code is reviewed every other day. By comparing new sessions, long conversations, approvals, and settings, we can identify areas where the same operation has different names or locations, or where the same state results in different outcomes.

## From requirements to release

The following arrangements are made at a scale that can be executed by a single person. Fine-tuning of text or spacing can be done only for comparison with previous versions and for returning to adjacent scenarios. When it comes to writing, focus, or switching between sessions, a functional prototype should be created first.

| Steps | What remains | Go through it with backend approval. |
| --- | --- | --- |
| 1. Observe | A practical task and the cost of failure | Hire someone to write while waiting for B. Note any omissions, miscisions, and mistakes, and record them separately. Write any unobserved items as assumptions. |
| 2. Definition | A verifiable promise; list items outside the scope | Discover B, complete A, then process B. No need to add a global approval center yet. |
| 3. Comparison | Two or three sketches with different structures under the same content | Three directions: request discovery, interrupt input, and verification of objects. |
| 4. Try it out | A pointable process and exception branches | First, let the person operate it themselves, then ask, “What did you just allow? Has the file been changed?” Misunderstandings can be avoided by changing the wording and order of questions. |
| 5 Implementation | Conversation lines and approval items | Use actual content to check the depth of themes, keyboard operations, and screen reading. After verification, it can be used on other pages. |
| 6 Acceptance | Comparison images before and after the same window, interaction records, and untested boundaries | Use the same content as the baseline, but with the order changed for two versions. Record the time when the correct request was found, the number of times the selection was incorrect, and whether the draft and focus are retained. |
| 7. Reviewing the past | A decision to retain or withdraw | If it’s easier to detect errors, the number of errors will increase. Retract the interactive changes. If only long titles are overlooked, prepare a narrow window for review. The scenario becomes a regression case. |

### A status specification for developers

| moment | Current Screen | Key Constraints |
| --- | --- | --- |
| A: Positive input; B: Arrival request | Draft of A remains unchanged, while B is marked for approval. | The current input method and focus remain unchanged. The sidebar can still be folded, and the elements within it can still be seen. |
| Proactively enter B | Verify targets, working directory, reasons, and this option | Only the request from the head of the current session can be processed. Neither previous clicks nor the Enter key from the previous layer can be used. |
| Selected, reply in progress | Options disabled, displaying "Submitting reply" | Submit the link only once. Even if you receive an approval reply, do not write "File has been modified" based on it. |
| Receive clear results | Update the tool's records locally. If there are new requests, display the new team leader. | Check the tools, the entire wheel, and the file results separately. Return to A to get the original draft. |
| Abrupt disconnection | Maintain readable records, explicitly marked as "results unknown" | It is not possible to infer success, failure, or whether the process has stopped. The old requests are non-operational, and no automatic resubmission will occur. |

The boundary is based on [Acceptance AC-03 to AC-09](../PRODUCT.md) and [Decisions with Approval and Unknown Results](../ARCHITECTURE.md#architecture-decisions). The details can be found in [Existing Tests](../../tests/App.test.tsx), such as `desktop layout keeps`, `drafts with their chats`, `do not cross sessions`, and `without leaking Enter`. These are the baseline requirements, covering layout, drafts, preview approval isolation, and menu navigation. For actual approval and Chinese input methods, please refer to [Development and Testing](../DEVELOPMENT.md). To distinguish between actual and preset sessions, please see [live()](../../components/workspace/preview.ts).

## Practicing UI review

Spend half an hour every week to focus on just one problem, such as “What level of notification is sufficient when a background task fails?” By writing predictions first, you can better understand where your assumptions may be incorrect.

1. **5-minute observation.** Record the process of using it once. Stop at the frame where the eyes need to find something, and the hands hesitate. Write down the two steps before the current frame and the expected next step.
2. **5-minute breakdown.** Find two products that handle the same issue, and then choose another product for cross-industry reference. Record for each product what it has solved, what it has sacrificed, and when it is not suitable. For example, [Things uses drag-and-drop positions to determine the ownership of new tasks](https://culturedcode.com/things/support/articles/2803582/). Kavo can learn from the way it assigns ownership at the point where actions occur. Desktop approval still uses clear buttons.
3. **Re-do in 10 minutes.** Close the reference, and draw two versions of your own long content. First, change the layout, and then fix the layout by modifying only one parameter, such as line spacing, emphasis area, or word order. Reduce the size to distinguish between primary and secondary elements. Read the entire paragraph in its original size. Finally, complete the process using only the keyboard.
4. **10-minute calibration.** First, write “I predict that users will first see…”. Then, find someone who can do it without any explanation. Compare the predictions with the actual behavior. Change “It’s too messy” to “I have already read four successful logs, but I didn’t see the approval below. Try to merge the successful records.” Check one week later to see if the next task also benefits from this.

**Conduct a readability test once a month.** Duolingo selects shapes and whitespace based on the emotions during small-screen recognition, batch production, and learning processes. The roundness in the illustrations also influenced the design of buttons. The [Duolingo Art Team's Evolution Diagram](https://blog.duolingo.com/shape-language-duolingos-art-style/) shows that for Kavo, we first tried to hide the product names and remove colors, then mixed the chat, approval, and recovery images with other tools. We asked people to identify images from the same company and provide reasons. If we can only rely on icons to make guesses, we need to check whether those recurring details are truly consistent.

## Review template

Just post it directly in a requirement or PR. When collaborating with AI, you can also give it the first four items. Let the AI generate two outputs with different structures, and then you can decide which one to choose.

```text
Who does what, and when? Which difficulties have we observed? Which assumptions still need testing?
What should users notice first? What should they do next? What must never happen?
Which existing positions, components, and status terms carry over? What exceptions are justified here?
Comparison content and conditions (long titles, no data, failures, light and dark themes, narrow windows, keyboard)
Which options did we compare? Who benefits from each one, and who bears extra costs?
Choice and conditions for reversing it
Evidence (before and after images, task performance, regression cases) and gaps
What should we keep, adjust, or remove after release? Who will review it?
```

If you want to see a complete demonstration, you can watch the sections as follows: [Apple's prototype video](https://developer.apple.com/videos/play/wwdc2026/227/) starting at 02:56, showing the multi-directional exploration; 07:31, highlighting the issues exposed after changing the content; and 11:19, explaining the adjustments made to the key interactions. During the design review, we used the [Figma's questioning approach](https://www.figma.com/blog/design-critiques-at-figma/), ensuring that each round clearly specifies what we hope others can determine.
