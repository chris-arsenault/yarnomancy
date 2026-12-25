# Narrative design research: features and agent skills

Research and proposal, 2026-12-24. It compares Yarnomancy with narrative design tools, craft writing and
recent studies of AI-written fiction. The six features and seven skills below are built, except for the
parts listed under [Not built](#not-built).

## What the research says

**AI-written stories give themselves away early.** A 2026 study had a model guess a story's ending
after every sentence. In the last fifth of the story, 61% of guesses were still wrong for New Yorker
fiction and 22% for the top ten AI models. After a rise in tension, the New Yorker stories kept 52% of
it and the AI stories 23%. AI judges using a scoring rubric still ranked the AI stories higher. [1]

**A detailed plan helps, and a thin outline does not.** The same study improved all three models it
tested by planning each beat's purpose, what it reveals or withholds, where the tension comes from and
how the stakes rise. For one model, late wrong guesses went from 14% to 34%. An earlier study with GPT-4
found that marking the turning points before writing beat a plain outline: readers ranked the
outline-only version least suspenseful 82% of the time. [1][2]

**Writers want analysis more than generated text.** Google DeepMind tested a story tool with 42 writing
experts. They rated its structure above its dialogue and asked for diagnosis of their own work. Its
scene plans record what the audience learns, how the audience feels and what happens, plus each
character's objective, stakes and obstacle. [3]

**Limits.** These studies used short stories, film synopses and scripts, not branching games. The tension
measure is about predictability, which its authors call necessary but not sufficient.

## What the two real manuscripts show

Measured through `read_story` and `read_plans` on the hosted studio, before these features existed.

| | Homeomorph | Catalyst Castellum |
| --- | --- | --- |
| Ordered cards | 80 | 55, plus 12 discoveries |
| Choices and optional goals | 14 outcomes | None |
| Outcomes that later writing depends on | 0 of 14 | Not applicable |
| Cards with no writing, or only a heading | 21 | 0 |
| Arcs, threads and events | 11 | 8 |

Homeomorph is mid-draft: its 10 scenes have only headings, and its 10 aftermath conversations and its
ending are empty. The game may also use some outcomes in play. At the time the studio warned
only about the reverse, a condition that nothing sets.

Homeomorph's scene intentions are written as long paragraphs inside the beats of one Event plan. Agents
were already planning what each scene should do, with no proper place to put it.

## Features

All of them keep the studio free of model calls.

### 1. Story check

One read-only report, as an MCP tool and a workbench page. It lists facts and gives no score.

- Outcomes that nothing later uses, and choices whose answers all lead to the same writing.
- Cards and passages that no route reaches, or that very few routes reach.
- Words and cards per route.
- Lines and words per character, and long absences.
- Empty cards, and beats that no scene shows yet.

Ink-Tester does the reachability part for ink by playing thousands of random routes. [4] Articy has a
conflict search and per-character word reports. [5]

### 2. What the audience knows

A beat has an optional role: it **raises** a question, **hints**, **answers** it, or **needs** it known. It
also says who learns it: the audience or a named character. From that the studio works out:

- what the audience knows and is still wondering at any scene, on a given route
- scenes that need something the audience has not been told on some route
- questions never answered, with the answering lines quoted so that a person can judge them
- what a character knows that the audience does not, and the reverse

`prepare_scene` returns this for the scene being written.

It follows Hitchcock's bomb under the table [6]: suspense comes from the audience knowing more than the character. For a mystery,
the same data supports the three clue rule: three independent clues for every conclusion the player must
reach. [7]

### 3. Blind reading, one stop at a time

A reading session only moves forward, so a blind reader cannot look ahead. At each stop the reader records:

1. what is happening, and what they would do next
2. what they are wondering
3. how they think it will end

The answers are saved next to the author's plan from feature 2. A question
the author never meant to raise is confusion. A correct ending guessed halfway through is lost tension.
Several readers on the same route show whether a guess is common.

The studio stores the answers. The chat client does the reading. The address from
`start_reading` opens a connection limited to the reading tools.

### 4. Scene purpose

Optional private fields on a scene: who wants what, what is in the way, and what is different at the end.
The last one shows on the storyboard card, so reading across the board shows whether each scene changes
something.

McKee's test is to compare the value at stake at the start and end of a scene; if it has not moved, the
scene is probably exposition. [8] Story Grid's spreadsheet tracks the same change for every scene. [9]

### 5. Follow a choice

Select a choice and see every later line, scene and ending that each answer changes, and how far away the
first acknowledgement is. The story check finds the gaps and this view is where a writer fixes them.

### 6. Shot planning for comics

Beside its art brief, a panel has optional framing (wide, medium, close), angle and the one thing the
reader must notice. The comic page shows the plan on each panel that has no art. Boords keeps camera
angle and framing per frame. [10] McCloud's five choices are moment, frame, image, word and flow. [11]

### Not built

- **A separate sketch for each panel.** A rough picture can be uploaded as the panel's art and replaced.
- **A thumbnail view of comic pages.** The comic page already lays panels out in reading order.

### Later, when a game needs it

**Lines chosen by situation.** Write many short lines with conditions and let the most specific match
play, avoiding recent repeats. Valve and Yarn Spinner both work this way. [12][13] It suits radio chatter and
incidental dialogue. It would need repeat rules and probably numeric values.

### Not recommended

- **A quality score.** Rubric judges ranked AI stories above professional ones. [1]
- **Built-in structure templates** such as three acts or the hero's journey. The original proposal avoided
  them, and writers in the DeepMind study objected to universal structures. [3]
- **Timed animatics, voice-over and translation tracking.** Other tools do these well and neither
  manuscript needs them yet.

### When to add a check

Type a relationship when the computer can find a specific contradiction that a careful reader would miss,
and the writer would record it anyway or it can be derived. Prefer checks that adding data alone cannot
clear. Refuse a save only for what breaks the audience's view, warn when an edit broke something, and
report the rest as places to look. Lists of plan fields left blank are out, because filling them in
does not improve the story.

## Skills

A skill holds a working method that applies to any story. A Writing guide holds the taste and rules of one
story or world. Skills tell the agent to call `read_guides` and follow it where they differ.

| Skill | Use it to | Main sources |
| --- | --- | --- |
| `story-development` | Turn an idea into a planned story | Parker and Stone, Kowal, tension study |
| `scene-writing` | Plan, draft and revise one scene or conversation | McKee, Swain, Ingold, Le Guin |
| `blind-reading` | Report what a first-time reader understands | Tension study, Sternberg |
| `story-editing` | Find what most needs fixing in a draft, fix it and answer comments | Story Grid, McKee, DeepMind study |
| `interactive-story` | Design choices, branches and consequences | Ashwell, Short, Failbetter, Mawhorter |
| `game-writing` | Write briefings, tutorials, radio lines and discoveries | Smith and Worch, Alexander |
| `comic-storyboarding` | Break a scene into panels and brief the art | McCloud, Wood |
| `character-writing` | Invent a person, their voice and how they change | McKee, Storr, Hagen, Johnstone, McAdams, Tannen |
| `story-threads` | Write beats and make threads cause each other | McKee, Kowal, Levitz, Darwin, television writers' rooms |
| `scene-setting` | Establish a place and let it affect the scene | Bowen, O'Connor, Wood, Kowal, Zwaan and Radvansky, production designers |
| `dark-comedy` | Write black humour that keeps the stakes real | Iannucci, Espenson, Kaplan, McDonagh, McGraw |
| `twists-and-reveals` | Plan, plant, time and write a reveal | Emmott and Alexander, Tobin, Aristotle, McKee, Alexander |

The last five each have a `references/sources.md`. It says how much of each source was read and which advice
is inference. Sources for the first seven are listed below.

## Where the skills live

The skills ship in the Yarnomancy plugin, from `plugins/yarnomancy/skills` in the `ahara` repository, so installing
the plugin from the Ahara marketplace brings all of them. This repository's rules keep writing advice out of its
code, and `read_guides` returns every matching guide in full, so storing these general methods as guides
would load all of them into every task.

## Sources

Items marked * I know only through summaries or search results, not the original.

1. [Sui et al., Spoiler Alert: Narrative Forecasting as a Metric for Tension in LLM Storytelling](https://arxiv.org/pdf/2604.09854), COLM 2026. Read through the results.
2. [Tian et al., Are Large Language Models Capable of Generating Human-Level Narratives?](https://arxiv.org/html/2407.13248v2), 2024. Read in part.
3. [Mirowski et al., Fabula](https://arxiv.org/pdf/2606.14411), 2026. Read in part.
4. [Ink-Tester](https://github.com/wildwinter/Ink-Tester)
5. [articy:draft feature list](https://articy.com/en/articydraft/feature-list/)
6. [David Bordwell on Hitchcock's bomb under the table](https://davidbordwell.net/blog/2013/11/29/hitchcock-lessing-and-the-bomb-under-the-table/)*. For Sternberg's suspense, curiosity and surprise, I relied on the summary in source 1 and search results
7. [Justin Alexander, Three Clue Rule](https://thealexandrian.net/wordpress/1118/roleplaying-games/three-clue-rule)
8. [Robert McKee, Do Your Scenes Turn?](https://mckeestory.com/do-your-scenes-turn/)
9. [The Story Grid Spreadsheet](https://storygrid.com/spreadsheet-foundations/)
10. [Boords features](https://boords.com/features)
11. [Scott McCloud, Making Comics](https://en.wikipedia.org/wiki/Making_Comics)*
12. [Elan Ruskin, AI-driven Dynamic Dialog](https://cdn.fastly.steamstatic.com/apps/valve/2012/GDC2012_Ruskin_Elan_DynamicDialog.pdf)*
13. [Yarn Spinner, saliency](https://docs.yarnspinner.dev/write-yarn-scripts/advanced-scripting/saliency.md)
14. [Trey Parker and Matt Stone, but and therefore](https://perell.com/note/but-therefore-rule/)*
15. [Mary Robinette Kowal, the MICE quotient](https://writingexcuses.com/16-36-deep-dive-into-milieu/)*
16. [Robert Yang's notes on Jon Ingold, Sparkling Dialogue](https://www.blog.radiator.debacle.us/2018/11/notes-on-sparking-dialogue-great.html)
17. [Dwight Swain, scene and sequel](https://en.wikipedia.org/wiki/Scene_and_sequel)*
18. [Ursula K. Le Guin, Steering the Craft](https://thebluegarret.squarespace.com/blog/steering-the-craft-leguin-review)*
19. [Sam Kabo Ashwell, Standard Patterns in Choice-Based Games](https://heterogenoustasks.wordpress.com/2015/01/26/standard-patterns-in-choice-based-games/)
20. Emily Short, [Beyond Branching](https://emshort.blog/2016/04/12/beyond-branching-quality-based-and-salience-based-narrative-structures/), [Small-Scale Structures](https://emshort.blog/2016/11/05/small-scale-structures-in-cyoa/) and [Storylets: You Want Them](https://emshort.blog/2019/11/29/storylets-you-want-them/)
21. [Mawhorter et al., Towards a Theory of Choice Poetics](https://cs.wellesley.edu/~pmwh/research/papers/towards-choice-poetics-fdg-2014.pdf), 2014
22. Failbetter Games, [The Decision Gap](https://www.failbettergames.com/news/the-decision-gap) and [Choice, Complicity and Consequence](https://www.failbettergames.com/news/choice-complicity-and-consequence)
23. [Matthias Worch and Harvey Smith, What Happened Here?](https://slidetodoc.com/level-design-workshop-what-happened-here-environmental-storytelling/), third-party copy of the slides, read in part
24. [Salgood Sam on McCloud's panel transitions](https://salgoodsam.com/mc/transitions/)
25. [Wally Wood's 22 Panels That Always Work](https://cloudfour.com/thinks/22-panels-that-always-work-wally-woods-legendary-productivity-hack/)*
