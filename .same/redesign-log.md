# Redesign work log — "Le Comptoir"

I'm checking that no components rely on components/ui, so I can move on. Next I'll update the todo list, then start writing the pages, beginning with a plan for the catalog page: a header with a kicker and a large title that shows either the full catalogue, the active category, or the search results, plus a count, and a colored aisle band when a category is selected.

I'm laying out the sidebar for the catalog: a sticky aisle index with counts, a price slider, an in-stock switch and a reset button, collapsing into a sheet on mobile. Above the grid I'll show the result count, removable filter chips and a sort select, with paginated loading and empty and error states to handle.

I'm working out how the results get sorted and how the price slider maps onto the filters, so that sliding to the ceiling clears the price limit. I also want the page count to reset whenever the filters change, and I'm planning the product page layout with breadcrumbs and a two-column view led by a large product visual.

I'm finishing the product page plan: a large framed visual on the left, with the name, price, stock line, quantity stepper, add-to-cart and WhatsApp buttons, and delivery info on the right. Below that comes a spec table, the description, related products from the same category, and recently viewed items, plus not-found and loading states and marking the product as viewed.

I'm sketching the rest of the product page: a sticky buy bar on mobile, and keeping the quantity local to each product. Next I'm moving on to the orders page, starting with the success view, a receipt-style card with the order number, timeline, items and totals.

I'm laying out the order lookup: a ticket-style form with the order number and phone, the phone checked before submitting, and the result shown as an order card with timeline, items and totals. On the right I'll list recent orders from this device so they can be reopened with the number prefilled. If ordering is offline, I'll still show the form but disable submit and point to WhatsApp instead.

I'm wrapping up the app shell: the top-level App switches between the four views, with the header, footer, cart drawer, checkout panel and toasts around them. The product page gets keyed by product id so its state resets, and main.tsx wraps everything in the shop provider.

I'm settling the lint fixes: the cart progress bar will become an aria-hidden div since the "Plus que X DH" text already says the same thing, and the role="status" elements may switch to `<output>`.

I'm going over the toast and status markup: the role="status" on the checkout warning will become an `<output>` element, and the quote-review block will drop its role and get aria-live="polite" instead, which is enough to fix the lint errors.

I'm swapping the `<i>` elements for spans, since Biome flags them as focusable on the aria-hidden pieces, and giving the topbar star its own class so the CSS can target it. I'm also dropping the role="search" from the search form, since `<search>` isn't a safe element for React 18's JSX types.

I'm writing the CSS tokens next: a paper-toned background, ink-blue text and borders, and a few muted greys for secondary text and dividers.

Still writing the CSS tokens...

Still writing the CSS tokens...

I'm defining the CSS color tokens now: a dark navy surface that stays a little darker than the paper background in dark mode, with light text kept constant on top of it. The palette covers the page background, cards, and inset surfaces, the three text tones, and the two line weights. It also includes a navy accent pair, an orange with an accessible text variant and a soft wash, and status colors for ok, warning, and bad.

Still writing the CSS tokens...

Still writing the CSS tokens...

Still writing the CSS base styles...

Still writing the CSS base styles...

Still writing the CSS base styles...

Still writing the button styles...

Still writing the button styles...

Still writing the CSS styles...

Still writing the CSS styles...

Still writing the CSS styles...

Still writing the CSS marquee styles...

Still writing the CSS styles...

Still writing the CSS topbar and masthead styles...

Still writing the CSS masthead styles...

Still writing the CSS masthead styles...

Still writing the CSS styles...

Still writing the CSS aisle strip styles...

Still writing the CSS search styles...

Still writing the CSS search styles...

Still writing the CSS search panel styles...

Still writing the CSS shelf label styles...

Still writing the shelf label styles...

Still writing the shelf label styles...

Still writing the shelf label sizes...

Still working on the photo and label layout for the product cards, so the photo fills the visual area while the shelf label keeps its padding.

Still working on the product card layout, with the label filling its container and the photo set as a white tile behind it.

Still writing the product card styles...

Still writing the product card styles...

Still writing the product card styles...

Still writing the product card styles...

Still writing the product card styles...

Still writing the CSS dialog styles...

Still writing the dialog styles...

Still writing the dialog styles...

Still writing the dialog and menu styles...

Still writing the toast styles...

Still writing the toast styles...

Still writing the footer styles...

Still writing the footer styles...

Still writing the footer styles...

Still writing the cart drawer and footer styles...

Still writing the cart drawer styles...

Still writing the cart line styles...

Still writing the cart totals and offline note styles...

Still writing the checkout styles...

Still writing the checkout field styles...

Still writing the checkout method styles...

Still writing the CSS home hero styles...

Still writing the hero title styles...

Still writing the hero title styles...

Still writing the hero figure and photo styles...

Still writing the hero caption and ticket styles...

Still writing the hero stamp and stats styles...

Still writing the hero stats and mobile layout...

Still writing the CSS styles for the aisle cards...

Still writing the aisle card styles...

Still writing the aisle card footer and responsive styles...

Still writing the CSS styles for the picks section and the service band...

Still writing the visit section styles...

Still writing the visit section styles...

Still writing the visit section's pegboard styles...

Still writing the catalog page layout...

Still writing the catalog page markup...

Still writing the catalog page markup...

Still writing the catalog page markup...

Still writing the catalog filter panel...

Still writing the catalog filter panel...

Still writing the catalog page chips and empty state...

Still writing the product page markup...

Still writing the product page markup...

Still writing the product page markup...

Still writing the product page markup...

Still writing the product page markup...

Still writing the orders page markup...

Still writing the orders page markup...

Still writing the orders page markup...

Still writing the order receipt markup...

Still writing the order receipt and success view...

Still writing the CSS page header styles...

Still writing the CSS breadcrumb and aisle badge styles...

Still writing the catalog filter styles...

Still writing the filter styles...

Still writing the filter slider and toggle styles...

Still writing the catalog toolbar and sort control styles...

Still writing the catalog toolbar and chip styles...

Still writing the empty-state and product page styles...

Still writing the product detail layout styles...

Still writing the product page CSS...

Still writing the product page price, stock, and buy-row styles...

Still writing the product page styles...

Still writing the product page CSS...

Still writing the orders page layout and the tracking card styles...

Still writing the orders page track card styles...

Still writing the receipt styles, with a zigzag edge along the bottom.

Still writing the receipt styles, with the dark-mode tokens re-scoped to light values so the inner text stays readable on the paper.

Still writing the receipt styles, adding the head row and the status chip.

Still writing the receipt styles...

Still writing the order-success and side panel styles...

Still writing the timeline styles...

Still writing the timeline styles...

Still writing the timeline dot and label styles...

Now I'm planning the RTL font setup: the display and mono stacks get Arabic fallbacks so Arabic glyphs render, and letter-spacing gets zeroed under dir="rtl" so Arabic letters still join properly.

Still working on the RTL overrides, now looking at the letter-spacing reset for Arabic text and the smaller display sizes for the big titles.

Still working on the RTL overrides, I'm making sure the Arabic fallback fonts take over without breaking letter joining, and setting up the page transitions and reduced-motion handling.

Now I'm sorting out the sticky offsets for the sidebars: the masthead plus the aisle strip comes to roughly 122px on desktop, so I'll set the sticky offset to 140px.

Now I'm checking the catalog page code, starting with the imports, and getting the titles set for the catalog, product, and orders views.

Still writing the catalog page imports.

Now I'm starting the catalog page imports and setting up the shop state it needs, including filters, search, and loading.

Now I'm working out the price slider: the ceiling and step should come from the full product range rather than the current search results, so the slider doesn't jump around as the query changes.

Still working on the price slider, switching it to a square-root-style mapping so the low end gets finer control.

Still writing the catalog price filter and aisle counts.

Still writing the catalog sort logic...

Still working out the catalog results: I'm sorting them by name with the locale-aware comparison and keeping the relevance default for browsing.

Still working on the catalog filters, deciding how the aisle list should be ordered by item count.

I'm writing the catalog title logic: if there's a search query, the heading falls back to the active aisle name or the default catalog title, and the query gets its own line beneath it.

Still writing the catalog page title and description, with a filter sheet that closes when the results button is pressed.

Still writing the product page code...

Still writing the product detail component, setting up the quantity state and pulling in the shop helpers it needs.

Still writing the product detail setup, pulling in the line limit, cart quantity, and stock state.

Still writing the product detail setup, now wiring up the related products and the recently viewed list.

I'm making related products rank higher when they share the same first word in the name, so a search for one enduit surfaces the other enduits first. Then the remaining sort keys are stock and sold count. For the stepper, I'm thinking about the upper limit when there's no remaining quantity allowed.

Setting up the orders page now: a lookup form with order number and phone, plus a prefill helper that sets the number and clears any previous error.

Still writing the orders lookup code, setting up the form submission and the request to fetch the order.

Still writing the orders lookup: the phone number gets normalised before the request goes out, and the order is fetched with both values.

Now I'm writing the CSS for the stylesheets: the base tokens and primitives in the main stylesheet, and the header and navigation chrome in a separate file.

Still writing the product and orders page styles, laying out the shared shelf and receipt tokens before the per-page rules.

Still writing the CSS light-mode color tokens and the text and surface variables.

Still writing the light-mode color tokens, covering the navy, orange, status, and label paper values.

Still writing the dark-mode color tokens, with a deep navy background and lighter text for the surfaces and lines.

Still writing the dark-mode tokens, adjusting the navy surfaces and the orange, status, and highlight colors so they read well on the darker background.

Now I'm sketching the font setup: Big Shoulders Display, Schibsted, and Spline Sans Mono are loaded at the weights I need, so for the mono text I'll cap at 600 rather than asking for a bold weight that isn't loaded.

Shared state, translations, the core components and the Home page are done; still to build are the catalog, product and orders pages, the thin App shell, the main.tsx wiring and a full stylesheet rewrite, and I'll update the todo list before starting the pages.

Now I'm drafting the Product page, the Orders page, the app shell, main.tsx, and the accessibility fixes, with the CSS split across several files to write in parallel.

Still writing the Product page component...

Still writing the Product page with the detail view, related items, and spec rows...

Still writing the Product page details: delivery info, the sticky mobile buy bar, and then the Orders page with its success view, lookup form, and offline state.

Still writing the Orders receipt component, with the order number, status chip, date, timeline, and line items.

Now I'm writing the receipt's totals and footer, with a barcode and the pickup or delivery label, and then moving on to the App shell.

Now I'm wiring up the app shell and main entry point, and swapping a few progress and status regions over to the accessible markup.

Now I'm wrapping up the accessibility fixes: the decorative star in the header gets a span with aria-hidden, the toasts drop their explicit status role since the section already announces politely, the timer becomes a span, and the search box loses its search role.

Now I'm turning to the CSS, which is the bulk of the remaining work, and I'm planning to replace the old index.css, with the fonts already loaded in index.html. I'm weighing whether to keep Tailwind's base layer, since its preflight would handle things like image and button resets, while the component classes don't rely on utilities. The main risk is class-name collisions with Tailwind's utilities, so I'm checking names like "chip", "price", and "step" against what Tailwind generates.

Still writing the CSS, and I'm weighing whether to keep Tailwind's base layer, since the preflight would cover image and button resets, while checking whether any of my class names collide with Tailwind utilities.

Still writing the CSS, splitting it across files: index.css for tokens, base, primitives and buttons, then separate chrome and page stylesheets.

Still writing the CSS, now deciding how to import the stylesheets: I'm weighing Vite's built-in @import against Tailwind's directive order, and leaning toward importing the split files from main.tsx to avoid ordering problems.

Still writing the CSS, now settling the design tokens: a light palette with paper and card backgrounds, navy ink, a muted secondary ink, and an orange accent with a darker text variant for contrast on paper.

Still writing the color tokens, with a dark palette that has its own paper, card, ink, and orange accent values.

Now I'm settling the dark palette, keeping the navy surfaces a shade darker than the paper and holding the light text constant on top of them. I'm also setting the font stacks, with Arabic fallbacks swapped in for RTL.

Still writing the CSS, with the font stacks and a Tailwind-aware design system, and with the dark palette and RTL fallbacks.

Still writing the CSS color tokens, filling in the light palette for paper, card, ink, and the orange accents.

Still writing the CSS color variables, with the design tokens and font stacks.

Now I'm defining the dark-mode color variables, with a darker navy base and lighter ink.

Still writing the dark-mode color variables, with the navy surfaces, orange accents, and status colors.

Still writing the CSS color and font variables, with the dark-mode palette and the hard shadow.

Still writing the CSS, now on the base styles and a grain overlay over the page body.

Still writing the CSS base layer, now adding a noise overlay for the grain texture and turning down its opacity in dark mode.

Still writing the CSS base layer, now on the focus outline and the section heading styles.

Still writing the CSS, now on the button styles: a primary orange button with a hard shadow that lifts on hover.

Still writing the button styles, and I'm settling the primary button: orange background with dark navy text for strong contrast, and a light border so it still reads in dark mode. The ink and ghost variants will follow the same pattern.

Still writing the CSS, now on the button and price styles, with the stepper and the price sizes to follow.

Still writing the CSS, now on the stepper's fieldset and buttons, the copy button, the timeline, and the marquee animation for RTL.

Right-to-left layouts need the marquee to move the other way. Setting the track to left-to-right direction keeps the duplicated copies in order, so the loop still works without reversing the animation offset.

Still writing the CSS, now on the marquee band and the stamp graphic, with the ring text styled in mono.

Still writing the CSS, now on the stamp's core and the circular text path, with the skeleton loader next.

Still writing the CSS, now on the skeleton loader and the state box and form alert styles, with the form field layout next.

Still writing the CSS, now on the form field layout: labels in small mono caps, inputs with a solid border that gets a hard orange shadow on focus, and an invalid state with error and help text.

Still writing the chrome stylesheet, now on the topbar and the sticky masthead, with the grid layout and the mobile breakpoint.

Still writing the chrome stylesheet, now on the brand mark, the footer variant, and the masthead search width.

Still writing the search bar styles, with the input padding, the clear and keyboard hint buttons, and the hero variant.

Still writing the search panel and its hit rows, with the thumbnails and title text.

Still writing the chrome stylesheet: the search input, its clear and keyboard-hint buttons, the dropdown panel and its rows, then the nav underlines and the language and cart buttons.

Still writing the CSS, now on the cart button's styling and the aisle strip with its scrolling tabs.

Still writing the chrome stylesheet, now on the aisle tabs and their hover underlines, then checking whether the sticky masthead gets too tall on mobile.

Still writing the chrome stylesheet: the masthead turns into two rows on mobile, so I'm considering dropping the aisle strip under 640px to keep the sticky header from getting too tall, and I'm sketching the dialog element as a full-screen container for the drawer.

Still writing the CSS dialog styles, making the full-screen dialog a transparent container so clicks on the empty area count as backdrop clicks, with the panel positioned inside it.

Still writing the dialog panels, with the drawer, menu, and bottom sheet each sliding in from their own edge.

Still writing the CSS, now on the dialog panel's sizing and the drawer's slide-in animation, with the checkout drawer set wider.

Still writing the CSS, now on the menu panel's link rows and the aisle list with its colored icons.

Still writing the CSS for the toast notifications, with a dark ink card, an orange hard shadow, and a warning variant.

Still writing the CSS, now on the footer: a navy band with an orange top border and the oversized wordmark, with the footer grid to follow.

Still writing the footer grid, with the column headings, link lists, and the WhatsApp button.

Still writing the footer bottom bar and the brand variant, then moving on to the product page's shelf label styles.

Still writing the shelf label styles, with the band, the product code, and the hole punch.

Still writing the shelf label CSS, now on the spec text and its sizing.

Still writing the shelf label's spec text and the swatch placement.

Still writing the shelf label's container, positioning it inside the product card visual.

Still writing the shelf label container queries, with the spec text sized in container units and smaller variants for thumbnails.

Still writing the thumbnail variant of the shelf label, shrinking the band and spec text and hiding the icon, with the container sizing in place.

Still writing the detail-view shelf label styles, with the band, body, spec text, and footer sized up.

Still writing the photo styles, with the image filling the card visual and a white tile behind it, and I'm wondering whether a static catalogue without image loading needs the photo element at all.

Still writing the product card styles, with the grid layout, the two-column mobile breakpoint, and the card's border, radius, and entrance animation.

Still writing the product card styles, now on the image area's pegboard background and the shelf label positioned inside it.

Still writing the product card CSS, now on the add-to-cart badge and the open button in the corner of the image.

Still writing the product card CSS, now on the add-to-cart badge, the open button's grid placement, and the meta row above the title.

Still writing the product card CSS, now on the name and price styles.

Still writing product card styles, now on the add-to-cart button's colors and border.

Still writing the product card styles, now on the add-to-cart button's border and its disabled state.

Still writing the cart drawer styles, now on the shipping progress meter and its bar, then the cart line grid and its thumbnails.

Still writing the cart line styles, the thumbnail and meta row, then the remove link and the totals list.

Still writing the checkout styles, now on the totals, the offline note, and the payment-on-delivery line.

Still writing the checkout styles, now on the payment method grid and its selected state.

Still writing the checkout styles, now on the payment method cards and the quote-review note, then the hero section of the pages stylesheet.

Still writing the hero styles in the pages stylesheet, with the blueprint grid background and the two-column hero layout.

Still writing the hero styles, with the title lines and the subtitle.

Still writing the hero styles: the hero search label, the quick-pick row, and its buttons.

Still writing the hero photo styles, with the image filling the frame and a navy backdrop.

Still writing the hero photo caption, with its overlay gradient and the bold title text.

Still writing the hero ticket styles, with its tilted label and the dark band across the top.

Still writing the hero ticket's dimensions and barcode, then starting the hero stats grid.

Still writing the hero stats CSS, with the four-column grid and the first figure's color.

Still writing the hero media queries, with the ticket and stamp shrinking on small screens.

Still writing the hero ticket and stamp sizing for small screens, then the section and aisle grid styles.

Still writing the aisle cards, with the colored band at the top and the hover lift.

Still writing the aisle card CSS, with the icon, name, and the clamped description.

Still writing the aisle card CSS, now on the all-aisles variant with its dark background.

Still writing the service section styles, with the navy background and the blueprint grid overlay.

Still writing the service steps styles, with the three-column grid and the large outlined numbers.

Still writing the service steps styles, now on the step headings, labels, and the facts grid.

Still writing the service section's facts grid and its responsive layout.

Still writing the visit section's CSS, with the two-column grid and the large heading.

Still writing the visit section styles, now on the visit list items and the pegboard frame.

Still writing the pegboard styles, with the brown masonite background and its dot pattern.

Still writing the pegboard labels, positioning each one with its own swing delay.

Still writing the pegboard label positions, with the second row of pegs spaced down the board so they don't overlap the first.

Still writing the pegboard styles, now on the tag in the corner and the swing animation for the hanging labels.

Still writing the page header styles, with the blueprint grid and the colored aisle band along the top.

Still writing the page header styles, with the breadcrumb trail and the selected aisle's colored band.

Still writing the aisle badge styles in the page header, with its fixed square size and flex layout.

Still writing the aisle badge styles, with the circular badge and its numbers.

Still writing the catalog ticket styles, with the barcode and the small-screen breakpoint.

Still writing the catalog layout styles, now on the filter panel and its grouped sections.

Still writing the filter panel styles, now on the aisle filter buttons and their grid layout.

Still writing the filter panel styles, now on the aisle option hover and selected states.

Still writing the range slider styles, with the track gradient and the thumb.

Still writing the range input styles, with the thumb and the rotated track.

Still writing the toggle styles, with the hidden checkbox and the track and knob sizing.

Still writing the catalog toolbar and the filter button styles...

Still writing the sort dropdown styles...

Still writing the catalog sort and chip styles...

Still writing the load-more and empty-shelf styles...

Still writing the empty-shelf label styles...

Still writing the empty-shelf styles...

Still writing the Product page markup, with the media frame and the info column.

Still writing the Product page markup, now on the price row, stock status, and the quantity stepper.

Still writing the Product page buy section, with the add-to-cart button and the cart note.

Still writing the Product page markup, now on the buy actions, the WhatsApp help link, and the perks list.

Still writing the Product page CSS, with the two-column grid and the gap between the media and info columns.

Still writing the product frame styles, with the pegboard background and the offset shadow.

Still writing the product frame's label, photo, and reference tag, then the media strip with its barcode.

Still writing the product page styles, now on the aisle tag, the title, and the reference row.

Still writing the product page styles, now on the price row, stock indicator, and the dot beside it.

Still writing the product page styles, now on the buy row, the add button, and the out-of-stock notice.

Still writing the product page styles, now on the details layout and the buy bar.

Still writing the product details styles, with the two-column layout and the spec table rows.

Still writing the product details styles, now on the buy bar that appears on small screens.

Still writing the buy bar styles for small screens, with its name text and button sizing.

Now I'm writing the Orders page markup, starting with the header and its breadcrumb trail, and a skeleton loading state and not-found message for the Product page.

Still writing the Orders page markup, now on the header breadcrumb and the order-success or tracking view.

Still writing the Orders page track form, now on the prefilled order number notice and the phone field row.

Still writing the track form, with the order number field and the phone field that flags invalid input.

Still writing the order lookup submit handler, checking the order number and phone before the request goes out.

Still writing the order lookup submit handler, checking the order number and phone, then sending the request and showing any error.

Still writing the Orders page success view, with the confirmation banner, the receipt, and the actions to continue or look up another order.

Still writing the track card styles, with the dark-mode color tokens re-scoped to light so the receipt text stays readable on paper.

Still writing the track card band and the receipt styles, re-scoping the color tokens so the text stays readable on paper.

Still writing the receipt styles, with its position and paper-like card.

Still writing the receipt styles, with its position and paper-like card, and a zigzag edge along the bottom.

Still writing the receipt's zigzag bottom edge, now trying a mask on the card instead of a border.

Still writing the receipt's zigzag edge, now using a mask with a wrapper for the drop shadow.

Still working on the receipt's zigzag bottom edge, now trying a conic-gradient mask so the cut-out shape shows through and the drop shadow follows it.

Still writing the receipt's header, with its label and dashed divider.

Still writing the receipt's status chip and its pending styling.

Still writing the receipt's line items, laying out each row in a three-column grid.

Still writing the receipt's line-item and total styles, now on the grand total and the footer with its barcode.

Still writing the timeline styles, with the four-column grid and the connecting line between steps.

Still writing the timeline dot styles, with the done and current states and the pulsing marker.

Still writing the timeline label colors and the cancelled-order notice styles...

Still writing the order success banner styles, with the check badge and the bold heading.

Still writing the Orders side card styles, with the sticky sidebar and the card headings.

Still writing the recent-orders and side-help styles...

Still writing the remaining styles: the media query that stacks the orders layout on narrow screens, then the page-level layout and transition rules, and a note that Arabic text needs a mono font with Arabic glyphs.

Now I'm working on the right-to-left stylesheet, starting with the Arabic font stack, where the mono font falls back to a font that has Arabic glyphs. The display headings in Alexandria run wider, so I'm shrinking the hero and page title sizes, and turning off letter-spacing in RTL so the Arabic letters keep joining.

Still working on the right-to-left stylesheet, now on letter-spacing: turning it off for all elements so the Arabic letters keep joining, and noting that the Latin product names will lose some spacing as a result, which is acceptable. I also need to remember that the product titles in display font get too large in RTL and should be reduced, while the shelf spec labels keep Big Shoulders.

Still writing the RTL overrides, now pinning the Latin-heavy labels and numbers to Big Shoulders so they stay legible next to the Arabic text.

Still writing the masthead layout, arranging the brand, search, nav, and actions into grid areas.

Still writing the masthead layout, with the burger button and brand placed in grid areas that shift on narrower screens.

Still writing the masthead's responsive CSS, with the burger and brand moved into a row and the search bar dropping to its own line on small screens.

Still writing the masthead and topbar styles, with the promo line, the star accent, and the location pinned to the far edge.

Still writing the masthead's sticky positioning and blurred background, then the skip link that jumps to the main content.

Still writing the kicker styles, with its mono label and the index badge that hides the bullet marker.

Still writing the CSS for the search hit thumbnails, cart line images, and the shared photo sizing rules.

Still writing the base styles, checking how the Tailwind preflight resets borders and how the global border color falls back to currentColor.

Still writing the base styles, now looking at how Tailwind's preflight interacts with the body font and whether to keep Tailwind at all, since its utility classes would still be generated from the unused UI components.

Still working through the stylesheet, now checking whether Tailwind's preflight and utility generation could clash with my class names, since the unused UI components are still scanned.

Still checking whether Tailwind's utility class names could collide with the class names I'm using in the markup.

Still checking whether Tailwind's utility class names could collide with the class names in my markup, and deciding to keep the Tailwind directives since the shadcn UI components still depend on them.

Still writing the Product page component, with its imports and the shared primitives.

Still writing the Product page, now wiring up the product lookup, the loading and error states, and the shared shop hooks.

Still writing the Product page, with the not-found state and its empty-shelf label.

Still writing the Product page detail view, starting with its props and the shop hooks it pulls in.

Still writing the Product page's detail view, wiring up the shop hooks, the quantity state, and the derived values for stock and cart limits.

Still writing the Product page's related-items sort, ranking products in the same category by whether their first word matches.

Still writing the Product page, now working out the related items by matching products on their first word and ranking them by stock and sales.

Still writing the Product page's spec rows, with the reference, category, format, and colour values.

Still writing the Product page, now deciding how to show the colour row in the spec list.

Now I'm finishing the Product page's colour row and the mobile buy bar, then moving on to the Orders page and the app shell.
