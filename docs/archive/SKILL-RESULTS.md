# Verifying delivery of skill tags

2026-12-27, macOS. Kavo versions `48d9a1f` and `d616fc6`. The official entry point is started using `nsh run --headless`, and the native window is operated using `nsh test --attach`. The two versions use temporary libraries, a temporary HOME directory, and newly generated test files. All three real CLI versions retain Kavo’s read-only permissions. The connection is established through loopback forwarding, and Ollama’s Qwen 3.5 9B is accessed. See also [Claude Code Cloud Skill Call](CLAUDE-RESULTS.md#cloud-skill-invocation).

## Results by backend

Test the `.agents/skills` project separately for each end, as well as the project's dedicated directory and the personal `~/.agents/skills` directory. The dedicated directories are sequentially `.codex/skills`, `.opencode/skills`, and `.claude/skills`. The personal skills are tested in another empty project. The following table only counts the rounds where messages are sent directly after being selected from the candidates.

| backend | Exact matching with the original version | New version: Exact matching | First Task Request for the New Version |
| --- | --- | --- | --- |
| Codex 0.180.0 | 3/3 | 3/3 | The CLI adds the skill itself; Kavo only sends the name. |
| OpenCode 1.19.6 | 2/3 | 3/3 | The main text is delivered with each request, without header metadata. |
| Claude Code 2.1.358 | 0/3 | 3/3 | The main text is delivered with each request, without header metadata. |

The original OpenCode tool was called 2 times and 6 times in the two project tests. The new version was not called the tool at all in the 9 rounds. The model responses were word-for-word consistent with the random values within the corresponding skills. Kavo’s user bubbles, titles, and consumed drafts only contained name references, while the workspace snapshots did not contain any additional instructions. The CLI’s own threads could retain the main text.

## Retesting

1. Create a `SKILL.md` file with different names for each directory. The random verification value should only be written in the main text, and the model is required to output only this value. Write another tag in the description to distinguish between the file header and the main text.
2. Every time a new session is created, select a skill from the candidates without any prompts. Check the tags and the user bubbles after sending. Before forwarding, compare the verification values and metadata markers from the first model task request. Exclude title generation, and verify the number of replies and tools used.
3. Open a new session in OpenCode, select the skill from `/`, remove the file, and then send it. It was tested that the draft tag is retained, and a prompt to re-select the option is displayed. The order of processing is `notSent`, and the number of model requests remains unchanged.
4. Automatic regression uses `sh tests/test.sh Daily.test.tsx --filter "daily commands"`. Two protocols are tested, the text is checked, the original user messages are rechecked, the same names are manually corrected, and the candidate option is disabled. The conversation is resumed without additional instructions.

## Three locally configured cloud models

2026-12-27, macOS, NSH 0.11.1 native development host. Each of the three blank projects has a `.agents/skills` skill with the same name. The verification values in the text are different, and there are no answers for the name, description, or input fields. Each time a candidate is selected in a separate project, the input field is checked before sending the result only once.

| backend | Cloud Model | Entrance | Results |
| --- | --- | --- | --- |
| Codex | GPT-6.3-Astra | Enter: $ Selected | Return the verification value of this project correctly |
| OpenCode | opencode/mimo-v2.6-flash-free | Input / Select and provide a brief hint | Return the verification value of this project correctly |
| Claude Code | Sonnet 5.5 | Enter: $ Selected | Return the verification value of this project correctly |

All three replies are matched. The user's bubbles only retain the skill tags and additional text. Check the Kavo snapshot to ensure there are no instructions in the text. Additionally, select the "Normal Template" from the `.claude/commands` section of the Claude project. The text can be edited in the "draft" mode. After clearing it, no message has been sent. This verification confirms the actual sending behavior of Kavo. The text in OpenCode and Claude Code is added by Kavo.
