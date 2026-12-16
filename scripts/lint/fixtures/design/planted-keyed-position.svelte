<!-- Planted: classes that pick the element they style by its place alone;
     then what house/keyed-position lets stand. -->
<div class="flex *:last:shrink">
  <span>one</span>
  <span>two</span>
</div>
<div
  class="grid [&>*:first-child]:pe-space-2 [&>:not(:first-child)]:mt-space-2"
>
  <p>words</p>
</div>
<div class="grid [&>:last-child:nth-child(odd)]:col-span-2">
  <p>card</p>
</div>

<div class="flex last:pe-space-2 *:data-gives-way:shrink [&>.mark-text]:flex-1">
  <span class="mark-text">words</span>
</div>
<ul
  class="[&>li:not(:first-child)]:mt-space-1 [&>:is(article,button):last-child]:col-span-2"
>
  <li>item</li>
</ul>
<article class="prose prose-sm">prose</article>
