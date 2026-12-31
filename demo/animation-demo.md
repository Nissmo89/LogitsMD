---
id: animation-demo
title: Numbers in Motion
summary: A rotating vector and repeated polls, both animated.
difficulty: easy
primary_category: math
tags: [vectors, sampling]
estimated_minutes: 6
version: 1
renderer: "1.2"
---

:::concept
The dot product $a \cdot b = |a|\,|b|\cos\theta$ changes sign as $b$ turns past a right angle.

A poll of $n$ random people wobbles around the true share $p$ with a standard deviation of $\sqrt{p(1-p)/n}$.
:::

:::playground
**kg + ::animate.** Watch $b$ turn around $a$. The sign of $a \cdot b$ flips at each right angle.

::animate{param="theta" from="0" to="6.28" duration="8"}

```kg
params:
  - {name: theta, value: 0.9, min: 0, max: 6.28, round: 0.01}
calcs:
  bx: (3 * cos(params.theta))
  by: (3 * sin(params.theta))
  dot: (12 * cos(params.theta))
layout:
  OneGraph:
    graph:
      xAxis: {min: -5, max: 5, title: x}
      yAxis: {min: -5, max: 5, title: y}
      objects:
        - Segment: {a: [calcs.bx, calcs.by], b: [calcs.bx, 0], color: grey, lineStyle: dashed}
        - Arrow: {begin: [0, 0], end: [4, 0], color: blue}
        - Arrow: {begin: [0, 0], end: [calcs.bx, calcs.by], color: orange}
        - Arrow: {begin: [0, 0], end: [calcs.bx, 0], color: green}
```

::readout{label="a · b" value="dot" digits=2}
:::

:::playground
**Custom component.** Each poll asks random people, and its result drops onto the plot. Click a dot to see who was asked, then drag the slider.

::poll{p="0.5" n="25" polls="30" seed="4"}
:::

:::example{title="Spread of a 25-person poll with p = 0.5"}
$$
\sqrt{\frac{0.5 \cdot 0.5}{25}} = 0.1
$$

So results typically land about 10 points from the truth.
:::

::::practice{type=numeric answer=5 id=spread}
With $p = 0.5$ and $n = 100$, what is the standard deviation in percentage points?

:::hint
$\sqrt{0.25/100}$
:::
::::
