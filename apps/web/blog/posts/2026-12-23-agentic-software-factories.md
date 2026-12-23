---
title: "Agentic Software Factories"
date: 2026-12-23
description: "An agentic software factory is a loop: idea, alignment, build, verification. My agents and I merged 1,763 pull requests in 2026 running it at work and at home. Here's how it works, why I verify after merging, and why the bottleneck is still me."
tags:
  - software engineering
  - ai
  - ai agents
---

Back in July I wrote about [AI decision fatigue](https://engel.dev/blog/ai-decision-fatigue/) but ended the article without an answer. The work had gotten 8x bigger, my capacity for decisions had not, and someone still needed to solve that part. While I haven’t solved it entirely, I suspect the answer involves a rather simple loop. That loop is commonly referred to as a Software Factory or an Orchestration Layer.

Some background first, because there is no shortage of people with opinions about software factories. I was one of three engineers who worked on the AI-native thesis at my company, and from there I helped build out our factory. Then I built my own at home, with a bootstrapped budget. Between the two, my agents and I have merged 1,763 pull requests this year (as of December 22nd, 2026).

{% chart "bar trend", "1,763 PRs Merged in 2026" %}
Month, Merged PRs, Lines changed (thousands)
Jan, 3, 0.5
Feb, 4, 0.4
Mar, 9, 25.5
Apr, 17, 32.6
May, 17, 12.9
Jun, 197, 144.2
Jul, 254, 236.1
Aug, 167, 147.6
Sep, 61, 229.4
Oct, 116, 262.4
Nov, 316, 463.5
Dec, 602, 488.7
{% endchart %}

June was when I went from using AI a lot to building factories around it. At work, four of us went all in on an AI first codebase. At home, I added specs and an agent harness to the [Sudoku app](https://syness.io/sudoku/) I was building.

From my article in July, I mentioned that pull requests are a shallow measure and I still believe that. They don't prove that the work was any good. However, they do help to measure throughput, which can be correlated with overall velocity. Based on the chart above it's safe to say that I've been using this agentic loop quite a lot in the latter half of 2026.

## The Loop

![A diagram showing the agentic factory loop](../../assets/images/source/2026-12-23-agentic-software-factories-1.jpg)

When I say software factory I mean a system where ideas go in, software comes out, and agents do the building in between. Every one I’ve worked on runs the same four steps:
1. Idea
2. Alignment
3. Build
4. Verification

Then you go back to the first step, because verifying what you built is where most of the ideas come from. A bug is an idea. So is an interaction that feels sloppy, or a feature you didn’t know you needed until you used the product. They all go in the front door and out the loading dock the same way.

Three of those four steps need a human. Build is the only one I hand off entirely, and that turns out to be the point. The factory didn’t take me out of the process, it moved me to the parts where my judgment and experience are worth something.

## Alignment

Alignment is making sure the agent understands what you are asking for. It’s also where I spend the time I used to spend reviewing code (in addition to the time I'd spend planning a project).

I start by refining the idea with an agent. I have it write up the requirements and then I check that they’re actually correct. Next I ask for designs, usually three to five variations, and I pick one or cherry pick pieces from each. If something is off in the design we fix it there, before a line of production code has been written. Once I’m confident in the approach the agent puts together a plan and I approve it.

Sometimes this takes a few minutes. Sometimes it takes a lot longer. [I’m building an app that recognizes Magic: The Gathering cards](https://tctutor.app/), and the machine learning pipeline behind it took several sessions, a few hours each, over the course of a week before I was ready to commit. That week caught card variants we were missing. It confirmed we were annotating the correct regions of the card and that a two step process made sense. It also left me with a much better understanding of how the foundation would be built, which I’m going to need when something goes wrong with it.

None of those would have been a quick fix later since annotating cards is a manual process, you want a human in the loop for this. If you train a model without the correct annotations it either won't work at all or it won't be as efficient as it could be.

The tricky part is knowing which work deserves a week and which deserves five minutes. Models can help and they’re decent at flagging risk, but an experienced engineer is more consistent at spotting what will be expensive to change later. If it’s cheap to change or low risk, build it and see. If it isn’t, slow down and plan it out.

This also helps with my biggest complaint from July, which was that everything I teach an agent vanishes when the session ends. The session still ends. The requirements, designs, and plans don’t. About 23% of the lines I’ve added to my personal projects this year are specs and change proposals, and the next agent is able to reference them if needed. Context engineering is fundamental to a productive factory that ships while you sleep.

## Build

This is the short section, because if alignment went well there isn’t much for me to do.

At work, issues queue themselves up automatically based on what’s blocking them. When one finishes, the next one starts. One night I signed off at 5pm and by 9am the next morning 38 of my Linear Issues had been picked up and merged. I wasn’t there for any of it.

That only works because of the planning I did before I closed my laptop. Without that you don’t have a factory, you have 38 surprises.

## Verification

Here’s the part that will make some people uncomfortable. I almost always verify after the code has merged into main and the build has been pushed to my phone for testing.

In July I was reviewing pull requests at 9am and again at 1pm. Now that review is optional, and it’s reserved for changes that are especially risky or consequential. The models decide what needs a human, and they’ve gotten good at it. When they’re wrong it’s usually because they were too cautious and asked for a review that wasn’t needed as opposed to skipping a review that was. [Jev](https://typesafe.ai/blog/introducing-system-one-models-and-jev) is another useful tool if you want something a bit more consistent.

What makes this okay is how quickly a mistake can be fixed. When a bug fix ships in a few minutes, or even an hour, most bugs stop mattering. My time is better spent using the product, finding those bugs, and noticing what could be better while I’m in there. Reading a diff rarely tells you that a screen is annoying to use. As we've also seen this year, human review doesn't mean secure either [as a researcher using Codex closed a Linux kernel vulnerability](https://www.cve.org/CVERecord?id=CVE-2026-139281) that existed for 20 years.

With that said, reviewing nothing isn't the answer either. You won’t notice or reproduce corrupted data by tapping around in the app, so things like schema changes still get a review before they merge. I also have Claude Fable 5.2 run regular security audits, plus a one-off whenever I’m working on something especially sensitive. The audits matter because a review only looks at what’s changing, and a security hole can sit in code that nobody has touched in months.

The person who owned the idea is the person who verifies it, both at home and at work. At work we also have a healthy dogfooding culture, so when anyone finds an issue it goes right back to the owner. That could be an article on its own so I’ll leave it there.

## Same Loop, Different Factory

The two factories I work in don’t have much in common beyond the core loop.

The one at work is built for a lot of contributors. It runs on Linear with a custom agentic workflow and a harness that produces reliable results. It has its own way of calculating risk and deciding what needs a human. So far 21 people have contributed through it, and most of them had nothing to do with designing the factory itself. They aren’t all engineers either. Our UI designers are contributing production code as well, which is the best sign I’ve seen that a factory can work for more than the people who built it.

The one at home is built for me. I lean on [Claude Code Projects](https://code.claude.com/docs/en/claude-projects) to work through the backlog and Claude Design for the designs. Each app gets a design system at the very start, and agents follow it when they design and again when they build. That’s a pile of decisions I only have to make once. The rest is tuned to my own tolerance for risk, which is easy when the only person I can upset is me.

Both work. I don’t think mine would scale past me though. At work the queue is deterministic, it does the same thing every time no matter who is using it. At home a lot of that consistency comes from me knowing how I like things done, and that’s hard to hand to a second person.

So if you’re building one of these, I wouldn’t worry too much about picking the right tools. They can be swapped out, and they will be. Get the loop working first.

## The Bottleneck Is Still Me

The loop doesn’t get rid of the bottleneck. It moves it to human judgment, and I think that’s the right place for it. Everything has some natural limit, and I would rather mine be how many good decisions I can make than how fast I can type.

We can push that limit out. Better alignment means fewer surprises, and better risk detection means fewer reviews. At some point though that person runs out of good decisions they can make for the day. You can add more people to the project (which is what we do at work) just remember that [Brook's Law](https://en.wikipedia.org/wiki/Brooks%27s_law) still applies to Software Factories.

I’m not writing this from the other side of the problem either. In July I recommended keeping a did do list, where you write down what you finished instead of what’s left. Then I stopped that practice and went back to a to-do list. Unsurprisingly to me, I noticed myself feeling more burnt out again.

So I’m starting the did do list up again. In July I called it a coping mechanism, but I think it’s closer to a part of the factory. A to-do list never runs out when agents can build whatever you put on it. The whole thing can only run as fast as I can pay attention, and I need something that tells me when I’ve done enough for the day.