# Workspace design principles

## Window and navigation

- Use projects and sessions for navigation. Keep the conversation and draft at the center of attention, with files and changes available for review. Users must still be able to switch sessions and start tasks when the side panels are collapsed.
- Show the source of items with identical names. Long titles may be truncated, but users must be able to see critical paths in full. Revealing actions on hover must keep the text and click targets in place.
- Give an empty session a clear next step. Only the project name in the welcome heading opens the project picker. Show the full path on hover. Underline the project name and “or start without a project” on hover or keyboard focus, keeping the background unchanged. Preserve focus and reading position after the first send, when changing the pane layout, and when returning to a session. Avoid replaying the welcome sequence.
- Compress secondary content first as the window narrows. Even with a long draft, a terminal, and an approval request open, users must be able to identify the target of the request, decline it, and return to the draft.

## Composer

- “Show bunny mascot” under Settings → General → New session is on by default. Store the preference locally. Turning it off hides the bunny and stops its animation.
- In a new session the bunny perches on the upper-right edge of the composer. It moves out of the way when space is tight or a hint appears. When idle, it blinks once and chooses a random activity after about 8 seconds. It then cycles through drinking water, typing, and jumping rope. Each activity has two sets totaling 4 sips, 4 bursts of typing, or 6 jumps. The bunny blinks and rests between sets. It retrieves the prop just once from behind the top edge, then closes the laptop or gathers the rope before putting it away. Each activity takes about 9.6 seconds including setup and cleanup, with a 20-second pause between activities. Pause idle behavior when a draft exists, the user types or drags, a menu opens, or the window loses focus.
- When released nearby, the bunny hops back. When dropped from high up, it accelerates downward with both ears streaming upward. Once the parachute opens, it holds the lines, squints, and sways gently. From other positions, it rides a small rocket. Its ears sweep back one after the other on ascent and spring forward gently as it slows. The return takes about 2.4 seconds regardless of distance. With Reduce Motion enabled, keep the bunny still and return it immediately on release.
- Distinguish path references from the content actually sent. Clearly indicate saving, queuing, sending, and adding input to the current turn. Explain the consequences before overwriting a draft, changing the target, or expanding permissions.
- Show the backend, model, and reasoning effort together. Identify the source of models with the same name. Distinguish the highlighted option, confirmed choice, and actual outcome. Leave unknown values unknown.
- Show the direction and scope of a handoff in an editable preview with a cancel action. Mark one-time delegations as applying only to the current turn. Label the sources of original results, reviews, and consolidated replies separately.
- Show context usage, subscription quota, and cost estimates separately. Distinguish pending, stale, missing, and genuinely zero values.

### Typing and completion

Position the menu near its trigger. Reverse direction or allow scrolling when space is limited. Keep keyboard highlighting, pointer actions, and the selected option independent. Give the input method first use of the confirmation key. Cancel closes the topmost temporary surface first. Neither action may accidentally send a message or stop a task.

## Messages and feedback

Keep the conversation readable as a continuous thread. Tool details may collapse. Failures, truncation, pending confirmations, and unknown outcomes must remain visible. Leave approvals undecided by default. Make it easy to back out safely from dangerous operations.

Background updates must never take focus, change the current draft, or force scrolling. Error messages should identify the affected item, what is known about the outcome, and a practical next step. Show exactly what copying, sharing, or rolling back will include.

## Visual standards

Use lightness and spacing to establish hierarchy. Keep meanings consistent across themes. Give warnings, selection, focus, and disabled states cues beyond color. Keep overlays legible and ensure that transparency preserves the clarity of text and feedback.

Use stable baselines and legible glyphs for mixed Chinese and English text, code, symbols, and long paths. Localize interface text while preserving user content, paths, and external names. Use motion to explain spatial relationships. Keep state changes apparent when motion is reduced.

## Acceptance checks

Repeat the same task in light, dark, high-contrast, and custom themes. Target contrast ratios of at least 4.5∶1 for normal text and 3∶1 for essential graphics. Complete the main actions once with only the keyboard and once with only the pointer.

Compose Chinese text in one session while another starts waiting for input. Narrow the window, zoom long content, and switch back. Verify composition, the draft, scroll position, and the approval target. Test real input methods, system focus, and accessibility in a native window.
