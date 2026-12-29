---
id: vector-operations
title: Vector Operations
difficulty: easy
track: Linear Algebra for Machine Learning
---

:::concept
Vectors add element-wise, a scalar scales every component, and the dot product
collapses two vectors into one number.

$$
(a,b) + (c,d) = (a+c,\; b+d)
$$

$$
k\,(a,b) = (ka,\; kb)
$$

$$
\mathbf{u}\cdot\mathbf{v} = \sum_{i=1}^{n} u_i v_i = \|\mathbf{u}\|\,\|\mathbf{v}\|\cos\theta
$$
:::

:::playground
Drag **u** and **v**. Watch the sign of the dot product as the angle passes 90°.

```kg
params:
  - {name: ux, value: 3,  min: -5, max: 5, round: 0.1}
  - {name: uy, value: 1,  min: -4, max: 4, round: 0.1}
  - {name: vx, value: -1.4, min: -5, max: 5, round: 0.1}
  - {name: vy, value: 2.3,  min: -4, max: 4, round: 0.1}
calcs:
  sx: (params.ux + params.vx)
  sy: (params.uy + params.vy)
  dot: (params.ux * params.vx + params.uy * params.vy)
  nu: (sqrt(params.ux^2 + params.uy^2))
  nv: (sqrt(params.vx^2 + params.vy^2))
layout:
  OneGraph:
    graph:
      xAxis: {min: -5, max: 5, title: x}
      yAxis: {min: -5, max: 5, title: y}
      objects:
        - Segment: {a: [params.ux, params.uy], b: [calcs.sx, calcs.sy], color: grey, lineStyle: dashed}
        - Segment: {a: [params.vx, params.vy], b: [calcs.sx, calcs.sy], color: grey, lineStyle: dashed}
        - Arrow: {begin: [0, 0], end: [calcs.sx, calcs.sy], color: green}
        - Arrow: {begin: [0, 0], end: [params.ux, params.uy], color: blue}
        - Arrow: {begin: [0, 0], end: [params.vx, params.vy], color: orange}
        - Point: {coordinates: [params.ux, params.uy], color: blue, drag: [{horizontal: ux}, {vertical: uy}]}
        - Point: {coordinates: [params.vx, params.vy], color: orange, drag: [{horizontal: vx}, {vertical: vy}]}
```

::readout{label="u · v" value="dot" digits=2}
::readout{label="‖u‖" value="nu" digits=2}
::readout{label="‖v‖" value="nv" digits=2}
:::

:::example{title="Compute the dot product of $\mathbf{u}=(1,2,3)$ and $\mathbf{v}=(4,-1,2)$"}
Multiply matching components, then sum:
$1\cdot4 + 2\cdot(-1) + 3\cdot2 = 4 - 2 + 6 = 8$.
:::

::::practice{type=choice}
What is the sum of $(2,3)$ and $(-1,4)$?

- [x] $(1,7)$
- [ ] $(3,-1)$
- [ ] $(-2,12)$
- [ ] $(1,12)$

:::hint
Add the first components, then the second.
:::
::::

::::practice{type=numeric answer=2}
Compute the dot product of $\mathbf{u}=(3,4)$ and $\mathbf{v}=(2,-1)$.

:::hint
$u_1v_1 + u_2v_2$
:::
::::

::::practice{type=choice}
Which vector is $3\cdot(1,-2,4)$?

- [ ] $(3,-2,4)$
- [ ] $(4,1,7)$
- [ ] $(1/3,-2/3,4/3)$
- [x] $(3,-6,12)$

:::hint
A scalar multiplies every component.
:::
::::

:::further
- [3Blue1Brown: Essence of Linear Algebra](https://www.3blue1brown.com/topics/linear-algebra) Start with chapter 1.
- [3Blue1Brown: Vectors](https://www.3blue1brown.com/lessons/vectors) Geometric, list and abstract views.
:::
