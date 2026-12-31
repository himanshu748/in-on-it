# In On It

**[Listen first](https://himanshu748.github.io/in-on-it/)** · [Watch the 90-second film](https://himanshu748.github.io/in-on-it/film/) · [Read the transcript](https://himanshu748.github.io/in-on-it/film/in-on-it.txt) · [Evidence and limits](docs/Proof.md)

**Everyone laughs. What did Dad miss?**

Maya sends a video from her wedding. “Hey Dad, look who made it to the wedding!” A roomful of people laugh. Dad is blind. He can hear every word.

In On It is a personal listening agent for short family videos. It watches a folder, learns how one listener likes things described, and makes a copy that leaves room for the voices already there. When Dad asks about a name, it can look through recordings he’s allowed to hear. He decides whether to play one.

The family is fictional. We made the animations and used synthetic voices. The edited films, search, file revisions and access checks come from working software.

## Listen first

Use Node 22.12 or newer and npm. The example collection is included. A fresh copy needs no cloud account, login, microphone or model download to play it.

```sh
npm ci --ignore-scripts
npm start
```

Open **[the listening experience](http://127.0.0.1:8492/#listen)**. Turn sound on. Text is available throughout.

1. **Hear original audio**. In those first few seconds, listen for what makes the guests laugh.
2. **Play with description**. Listen for the laugh coming back.
3. Choose **Hear Dad** or ask “Was that Pickles?” The agent offers a recording. Choose **Play note**, then **Hear Dad’s reply**. His reply is a performance. Nothing is sent. **Why this note?** explains the match.
4. Choose **Play a different ending**. The original soundtrack is identical. Ask the same question, then **Compare both cuts**. Switch to **Guest** to see what another wedding guest can access.
5. As Dad, try **Recordings → Find exact words** and enter “sat on my shoulder”. You can also type “Find the words sat on my shoulder” into the player. A different Pickles turns up. The agent keeps this phrase search separate from the video.

To try the story by keyboard, focus **Hear original audio** and press Enter. Press Enter again after each clip finishes to follow the story. You can move focus away at any time. **Listening settings** on the opening screen lets you use a screen reader for prompts, disable single-key shortcuts or change captions. The descriptions and recordings still play on request.

Try **My agent** on **Dad’s favorite chair** to see a description fit between two lines of speech.

<details>
<summary>See the player after listening</summary>

![The wedding video paused at its reveal, with a synchronized transcript and a question about Pickles](docs/Player.png)

</details>

### Take it offline

```sh
npm run build:listen
```

The export step requires FFmpeg with libx264. Open `dist/In-On-It-Listen-First.html` directly. It includes the fictional library, audio, fonts and prepared edits. It works without the server. It does **not** connect to accounts or run the models. A role switch inside a public example cannot protect secrets. Never bundle personal material.

### Try the lightweight web preview

```sh
npm run build:site
npm run test:site
python3 scripts/release.py ../In-On-It-Web.zip --site
```

Use `dist/site` with a static server, or unpack the ZIP under a single web path. The HTML contains the controls, fonts and fictional text. The opening audio loads by itself. The films and notes are separate files, so they can wait until the listener wants them. [Web preview details](docs/Deployment.md#web-preview) include a loopback command. Both replay formats work independently of the private Sprite.

## Teach it something the wedding demo has never seen

For a **private single-user Mac** with a local system voice, install the optional inference tools. Allow space for about 502 MB of pinned model files plus their dependencies. See [installation and data flow](docs/Deployment.md).

```sh
npm run setup
npm run doctor
npm start
```

1. Select **Add video** and choose [visitor.mp4](kits/teach/visitor.mp4). It has no audio and its subject is absent from the reference album. Listen to the tentative suggestion if you want to. No guess goes into an edit on its own.
2. Review the suggestion, enter “A yellow rubber duck sits in a blue armchair.” Select **Recognize this again**, then **Save and prepare video**.
3. Set the description to come after the original. Import [again.mp4](kits/teach/again.mp4), a second shot. The agent can now use the approved line without asking again. Check the transcript and the timing.
4. Visit **My agent → Pictures I’ve learned** to forget it. Earlier exports remain yours.

The private agent accepts short MP4 or MOV videos, 1–20 seconds and up to 25 MB. It also checks `private/inbox` while running. New material stays on this computer in local mode. The local experience has no cloud speech recognition. An arbitrary upload may lack speech captions. Use only material you have permission to process.

## Inside one decision

| Question | What the agent does |
| --- | --- |
| Did someone send a new cut? | The [Box workflow](src/workflow.mjs) checks file versions in its own folder. It returns a described movie and a text transcript and avoids a new revision on an unchanged retry. |
| What is visible? | [Vision](src/vision.py) compares several frames with separate object portraits or a view the listener approved. A weak match goes to review. A free-form caption is a tentative suggestion. |
| Where can it speak? | [Timing](src/sound.mjs) combines Deepgram word boundaries with measured quiet. [Rendering](src/media.mjs) uses the gap when it fits, extends the picture when it needs room, or waits until the end. |
| Which Pickles? | [Retrieval](src/library.mjs) constrains Pinecone search to permitted notes and a literal name, then checks scene evidence. A same-name bird is a deliberate false lead. |
| Who can listen? | [WorkOS AuthKit and FGA](src/auth.mjs) check the recording revision. Consent, an audio request, and a transcript are separate decisions. No old note is mixed into a shareable movie. |

On a Fly Sprite, **Box, Deepgram and Pinecone** run through the Sprites connector gateway. **WorkOS** runs through its Node SDK in staging. See [private deployment](docs/Deployment.md) and [the evidence, counterexamples and limits](docs/Proof.md). The [art notes](art/README.md) cover the original 3D scenes.

## Check a copy

```sh
npm run check
npm run test:browser
npm run test:listen
npm run build:listen
node scripts/verify-intro.mjs dist/In-On-It-Listen-First.html
```

Browser tests use installed Chrome. With Playwright Chromium installed, set `PLAYWRIGHT_CHROMIUM=1`. For the WebKit path, install WebKit through Playwright and set `PLAYWRIGHT_WEBKIT=1`. On macOS, Option-Tab includes links and buttons when using WebKit’s default keyboard settings. The first listening route works without these tests.

With local inference installed, run `npm run proof:media` and `npm run proof:vision`. On macOS, `npm run proof:personal` and `npm run test:teaching` exercise the two unfamiliar clips. These tests use staged material. The [cloud checks](docs/Deployment.md) are opt-in and can consume service allowances.

### Scope

This is a Hack-mas prototype for one short, visible reveal in a personal video. Its examples use English, an intentionally small album and reviewed dialogue. It cannot infer someone’s identity, know what a family meant, or guarantee that a proposed memory is relevant. The design still needs evaluation by blind and low-vision listeners. The [study plan](docs/Listening.md) makes that next step concrete.
