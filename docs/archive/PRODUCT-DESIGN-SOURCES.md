# Kavo Design Research · Seven Reusable Decisions

While typing in one session, an approval request comes from another session. How can one notice it, while still completing the current task? This is a scenario where AC-03, AC-05, and AC-06 overlap in the [First Release Acceptance](../PRODUCT.md) process. The following examples use this scenario to test seven approaches. The first paragraph of each section comes from the original team, while the subsequent exercises are suggestions from Kavo, and have not yet been verified by users.

## 1. How early do we need a working prototype?

GitLab first assesses the risks associated with decisions. High-risk areas should be verified by users as early as possible; low-risk changes can be released after collecting feedback. Once the prototype can explain the problem, start developing the runnable version. After delivery, re-examine typical and non-typical processes every week. It is recommended to combine the phrases "Ideate and iterate" with "Build and ship". [GitLab · Product Designer Workflow](https://handbook.gitlab.com/handbook/upstream-studios/product-design/workflow/)

**Practice** The spacing can be checked through static comparison. The approval process requires testing with a keyboard. Have someone use a Chinese input method to select option A, while at the same time generating a simulated request for option B. Observe what happens after pressing Enter, and then ask “How are the two sessions currently?”. Record any mistakes or omissions separately. The two situations require different corrections.

## 2. Can an appealing design support the whole product?

In 2024, the navigation restructuring that affects usage habits will be reserved for later. The team has completed the integration of the entire page into a prototype, and is now checking the platform environment, theme appearance, and information hierarchy. Refer to the original three comparison diagrams, and then look at the progress chart under “Milestones”. [Linear · How we redesigned the Linear UI](https://linear.app/now/how-we-redesigned-the-linear-ui)

> Core view stress testing → Define component behavior → Implement and internally test → Invite for testing and phased release → Full release

**Practice** Keep the same set of content, and retain the three diagrams for daily chatting, long tool output, and waiting for approval. Repeat the process under a narrow window. If any of the diagrams indicates a mistake in the target object, then revise the layout used in all three diagrams. For personal projects, development previews and limited trials can be used instead of complex release facilities.

## 3. How do we learn to judge details?

By 2026, Linear found that common operations between pages were gradually occurring in different locations. The team made further adjustments, reducing the visual prominence of the sidebars, and using in-app switches to compare the old and new versions on the same page. It’s worth seeing the comparison charts with annotations and the development toolbars in the demonstration. [Linear · A calmer interface for a product in motion](https://linear.app/now/behind-the-latest-design-refresh)

**Practice** First, hide the new version. Predict which part you will modify, and then check what the author has changed. When switching to Kavo, check the exceptions in the [sidebar](../../components/workspace/Sidebar.tsx). The running and approval icons use the same dot shape; when hovered over, the menu will replace the dot. Try to only weaken regular lines, and keep text for lines that need approval. Can the request still be found when the mouse passes over or when the color is removed?

## 4. Does a consistent style require uniform density?

Apple combines font size, font weight, and line spacing to create text styles. Refer to the Chinese explanation for demonstrations of calendar titles and long paragraphs. The former uses increased font weight to emphasize, while the latter maintains the same font size. Compare the line heights of the three styles. [Apple · Details of User Interface Font Types](https://developer.apple.com/cn/videos/play/wwdc2020/10175/)

**Practice** Use the same set of commands, written in both Chinese and English, for the session title, body text, and approval details. The title should be readable without difficulty, the body text should be able to be read continuously, and the target path in the approval details should be verifiable. Any discrepancies in the long path names should be indicated at the end. Also, ensure that the person checking can see the key file names.

## 5. Should identical colors share a single value?

GitHub Primer categorizes colors into basic values, general-purpose values, and special values for a few specific components. Refer to the Wiki examples in "Color design tokens" for a clear comparison. The names used in the examples are the same, and the theme determines the actual color. [GitHub Primer · Color usage](https://primer.style/product/getting-started/foundations/color-usage/)

**Practice** Assuming that the brand color will be changed tomorrow, where should these changes be made? If it’s necessary to adjust the selected items and the “to be approved” notifications separately, then name them accordingly. First, distinguish the purposes in the code. Once there are specific restrictions for a certain component, then add a dedicated value for it.

## 6. How can typography be distinctive?

Mailchimp distinguishes between a consistent brand voice and a tone that changes depending on the reader’s situation. Refer to the "Tone" section, especially the difference between the tone used when tasks are completed and when encountering difficulties. [Mailchimp · Voice and Tone](https://styleguide.mailchimp.com/voice-and-tone/)

**Practice** Establish a writing agreement with Kavo. First, state the verifiable facts. For example, when waiting for a file to be modified, write "Codex is waiting for you to confirm this command". When the connection is lost, write "Connection has been lost; it is not possible to confirm whether the command was executed. Please check the project files first". Both sentences convey the current situation, and the second sentence provides a safe next step.

## 7. When should a component join the shared library?

GOV.UK divides the evaluation into two steps. When proposing a solution, it is necessary to provide evidence of multiple requirements, as well as confirm that the existing solutions are insufficient. During the release phase, it is necessary to check whether the solution can be used by users, complies with existing standards, and can be adapted to various scenarios. The second table specifically lists the tests for users with disabilities and auxiliary technologies. [GOV.UK · Contribution criteria](https://design-system.service.gov.uk/community/contribution-criteria/)

**Practice** Place the sidebar and the [approval bar](../../components/workspace/ApprovalBar.tsx) together. The two sections can share the status name and visual cues. Only the approval bar requires verification and submission of selections. First, place the shared sections in the [component preview](../../UiPreview.tsx) for reference, while maintaining the independence of the approval logic. Record the tested scenarios and unmet boundaries for future reference.

## The next time you see good design

Close the reference diagram, repeat this sentence, and then draw your own version.

> It makes it easier for people to do ____, but the cost is ____. Our users still need ____, so we need to retain ____ and fix ____. If there are any issues during the trial, we need to reconsider.
