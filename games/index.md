---
layout: layouts/page.njk
title: games · danbot lab
description: "A collection of free browser games: a checklist of every DC Metro station you've visited, a paper plane you throw and steer with your phone, a daily trivia game, a poker-meets-Scrabble word game, and a custom bingo board generator with shareable links. No download, no sign-up."
---
{% from "macros/cards.njk" import feature_cards %}
# Games

{{ feature_cards(features.games) }}
