# What changes when the picture changes?

**Play the [dinosaur original](../kits/party/source/dino.mp4) and the [astronaut original](../kits/party/source/orbit.mp4) with the screen covered.** Both decode to the same mono 16 kHz audio. The words, laughter and applause cannot distinguish the two films. In the player, ask the same question on each one.

These results come from a private development setup on **30 December 2026 UTC**. The examples, collisions and voices are deliberately staged. The links are records from specific runs. They are neither independent evaluations nor a guarantee of future performance.

## A decision you can hear

| Run | Observable outcome | Evidence |
| --- | --- | --- |
| Wedding | 10 of 13 frames supported a dinosaur. The agent held the picture for 93 frames from 2.875 s. The laughter starts after the description. “Pickles” can lead to a wedding recording. | [Edit](../kits/party/edits/dino/during.mp4) · [Cues](../kits/party/edits/dino/during.vtt) · [Sprite run](../kits/party/edits/dino/proof.json) |
| Other wedding cut | Same decoded sound. Two little astronauts. No offer for “Pickles”. | [Edit](../kits/party/edits/orbit/during.mp4) · [Sprite run](../kits/party/edits/orbit/proof.json) |
| Birthday | An upside-down mug with a star. Try “Lucky Star” and choose to hear the description after the film. | [Edit](../kits/party/edits/cup/after.mp4) · [Sprite run](../kits/party/edits/cup/proof.json) |
| An unfamiliar arrival | A 10 s chair video arrived in Box under a name outside the examples. The watcher saw a bear in 17 of 20 sampled frames, prepared it in 37.096 s including media work and exported a longer edit. | [First arrival](proof/incoming.json) |
| A better chair edit | Trimming the narrator’s edge silence fit the line from 3.417 to 6.137 s between words at 3.360 and 6.320 s. The picture moves throughout. The revised export is still 10 s. The second run reused a cached voice. | [Revised edit](../kits/party/edits/bear/during.mp4) · [Cues](../kits/party/edits/bear/during.vtt) · [Revision](../kits/party/edits/bear/proof.json) |
| A new personal reference | The agent held an unknown duck for review. After one correction and a restart, it recognized 6 of 8 frames of a second shot, remembered “after”, and returned to review after forgetting. A guest could not open the upload. | [Mac check](proof/personal.json) · [UI check](proof/teaching-ui.json) |

The two wedding files are different inputs, with the same audio hash. The [media check](proof/media.json) decodes eight final edits, compares source segments outside the insertion, and checks for overlapping transcript cues. The minimum measured segment correlation exceeded 0.99. The files are re-encoded. This is a signal check, not a claim that all voices are perceptually unchanged. See [the measuring script](../scripts/verify-media.py). Where a film can leave a natural pause intact it does, otherwise the extension follows the idea of [extended audio description](https://www.w3.org/WAI/WCAG22/Understanding/extended-audio-description-prerecorded.html).

## Where each partner matters

**Box.** The agent reads a version from its own incoming folder, checks the source again before delivery and writes both the movie and transcript. A [live version exercise](proof/box.json) replaced the wedding shot under the same filename. Both outputs advanced from version 1 to 2 with stable file identifiers. Repeating version 2 left them untouched. The output scripts contain no private story. The originals are separate from the returned edits. [Workflow](../src/workflow.mjs) · [Box connector discussion](https://community.fly.io/t/box-connector-enable-file-upload-and-version-endpoints/29168)

**Deepgram.** Nova-3 returned word timings and recognized a spoken question through the private Sprite. Aura-2 rendered the descriptions. The [microphone check](proof/mic.json) supplied a synthetic WAV as Chrome’s microphone, paused existing playback, waited for consent, played the recording and interrupted it. This does not test a physical microphone or a variety of accents. The demo dialogue and sound captions were reviewed against the authored scripts. For example, the [first chair transcript](proof/incoming.json) has a recognition error. The [published cues](../kits/party/edits/bear/during.vtt) correct it. [Media code](../src/media.mjs) · [Deepgram utterances](https://developers.deepgram.com/docs/utterances)

**Pinecone.** The Sprite uses a Documents index for two tasks. Image queries compare a CLIP frame to a separate catalog of portraits. Text queries use the listener’s permitted note revisions, a literal name constraint and an E5 embedding for the scene. A separate rule decides if a candidate is worth offering. [Retrieval code](../src/library.mjs) · [Pinecone search](https://docs.pinecone.io/guides/search/hybrid-search)

**WorkOS.** Two authenticated staging members could read the shared film. Only the member granted access to a specific note revision could find and play the recording. A different revision was denied. After revocation, pending play, the earlier media link and the transcript returned 404, the search returned no offer and the film still returned 206. The [Sprite](proof/access.json) and [loopback](proof/access-loopback.json) runs used real AuthKit sessions and FGA, then removed the test objects. The redirect was checked. Nobody completed a manual browser sign-in. A revocation stops subsequent requests and cannot retract audio already received. [Authorization code](../src/auth.mjs) · [WorkOS access checks](https://workos.com/docs/fga/access-checks)

## Failures that changed the design

### A dinosaur became a frog

With the dinosaur portrait withheld, an early run [picked a frog](proof/vision-first.json). A string of consistent guesses alone can all be wrong. The current [decision rule](../src/vision.py) needs neighboring frames, separation from alternatives, one strong frame and no second supported object. A saved view has a higher threshold than a catalog portrait. The four films met the expected decisions on [28 development variants](proof/vision.json), including altered lighting, blur and absent references. These thresholds were tuned using this collection. A CLIP cosine score is not a confidence percentage. The [duck exercise](proof/personal.json) tests an additional scene in the same art style.

### A search winner can still be a bad answer

We wrote [20 scenes](../tests/corpus/scene-pairs.tsv) and [20 same-name distractors](../tests/corpus/collisions.tsv). Each scene had a target, a highly similar unnamed note, and a different note with the same name. The aim was to make pure scene search fail. We then removed the target from each query and left the distractor in place.

| Test on these deliberately difficult cases | Result |
| --- | --- |
| Correct note ranked first by dense scene similarity alone | 0 of 20 |
| Correct note ranked first after applying the spoken phrase | 18 of 20 |
| Wrong offers with the correct note removed, before the second evidence requirement | 5 of 20 |
| Wrong offers with the correct note removed, after that change | 0 of 20 |
| Correct offers with the note available, after that change | 11 of 20 |
| Good notes withheld by the stricter rule | 9 of 20 |

[Before](proof/pinecone-before.json) · [After](proof/pinecone.json) · [Run the experiment](../scripts/verify-retrieval.mjs) · [Inspect the rule](../src/relevance.mjs)

The name must be in the recording. A visible subject needs a second anchor such as the occasion or another distinctive object. Conflicting occasions count against the match. Two supported notes prompt a choice. These are English heuristics with a real cost in missed memories. The exercise is a regression test designed during development, so it cannot estimate accuracy in real archives.

### Remembering a line without trusting a guess

If Dad remembers a few consecutive words, he can choose **Find exact words** or say “Find the words sat on my shoulder”. That recovers the parakeet recording while leaving the wedding unlinked. It also works for a note with no nickname. The player asks before playback. A direct search cannot pin a connection, even through the API.

As a separate exercise we supplied the **last three words of each intended transcript** to the [live index](proof/pinecone.json). Eighteen excerpts were unique. Two phrases, “cut the cake” and “the night sky”, each occurred in two notes and prompted a choice. The lookup included all nine recordings withheld by scene matching. Removing every recording containing each phrase produced zero offers. We checked each result against the matching transcripts. This measures literal lookup with the answer in hand. It cannot tell us how often a person will remember a phrase. Signed [access tests](proof/access.json) include an exact phrase before and after revocation.

## Interaction checks

- [Chrome local player](proof/browser.json) and [standalone player](proof/offline.json) each examined 28 states. [Local opening](proof/listen-local.json) and [standalone opening](proof/listen.json) each examined 13 states. [Teaching](proof/teaching-ui.json) covered eight more. These include repeated screens under different conditions.
- Playwright WebKit on macOS covered the same [local player](proof/webkit-browser.json), [offline player](proof/webkit-offline.json), [local opening](proof/webkit-listen-local.json), [offline opening](proof/webkit-listen.json) and [teaching flow](proof/webkit-teaching-ui.json). It exposed a focus handoff problem and a different WAV media type. Both are now exercised in the checks. These runs do not stand in for a physical iPhone, Safari or VoiceOver.
- The automated checks found no flagged axe violations in those states. They cover keyboard paths, settings, focus transitions, narrow widths and the guest view. The opening checks follow both cuts through the keyboard controls, confirm the visual reveal is absent from the initial accessibility tree, and test that focus stays put when a listener moves it. The offline checks block browser storage and still exercise the screen reader prompt setting. An automated scan cannot tell us whether listening is enjoyable or whether a particular screen reader announces the right things at the right time.
- In [Chrome](proof/site.json) and [WebKit](proof/webkit-site.json), the static web version requested no media before the first action. The 343,374-byte opening page needed only 161,538 bytes of audio to reach the reveal. That audio decoded to the very same stereo PCM as the source. The player waited for approval before requesting the note audio. Both engines showed four usable links with JavaScript disabled. These are file sizes from this build, independent of HTTP headers, compression and network conditions.
- The sample HTML is a replay of prepared material. The signed permission test, live search, voice path and folder processing took place separately. See [deployment](Deployment.md) for the boundaries and [the listening protocol](Listening.md) for questions that remain open.
