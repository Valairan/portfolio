// Shopify storefront for a static site.
//
// Talks to the Shopify Storefront API (GraphQL) straight from the browser with the
// PUBLIC storefront token from site.config.js. Products render into #shop-live, the cart
// lives in Shopify (its id is kept in localStorage), and "Checkout" sends the buyer to
// Shopify's hosted checkout. If Shopify isn't configured or fails, the static Etsy cards
// in #shop-fallback stay visible.
(function () {
    const config = window.SITE_CONFIG || {};
    const shop = config.shopify || {};
    const etsy = config.etsy || {};

    // "Also on Etsy" link, independent of Shopify.
    if (etsy.shopUrl) {
        const footnote = document.getElementById("etsy-link");
        footnote.querySelector("a").href = etsy.shopUrl;
        footnote.hidden = false;
    }

    if (!shop.domain || !shop.storefrontToken) return;

    const ENDPOINT = `https://${shop.domain}/api/${shop.apiVersion || "2026-10"}/graphql.json`;
    const CART_KEY = "valairan.cartId";

    const $ = (id) => document.getElementById(id);
    const live = $("shop-live");
    const fallback = $("shop-fallback");
    const drawer = $("cart-drawer");
    const backdrop = $("cart-backdrop");
    const linesEl = $("cart-lines");
    const countEl = $("cart-count");
    const subtotalEl = $("cart-subtotal");
    const checkoutEl = $("cart-checkout");
    const cartButton = $("cart-open");
    const toastEl = $("toast");

    let cart = null;
    let busy = false;

    // ---------------------------------------------------------------- API

    async function storefront(query, variables) {
        const res = await fetch(ENDPOINT, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-Shopify-Storefront-Access-Token": shop.storefrontToken,
            },
            body: JSON.stringify({ query, variables }),
        });
        if (!res.ok) throw new Error(`Shopify responded ${res.status}`);
        const json = await res.json();
        if (json.errors && json.errors.length) throw new Error(json.errors.map((e) => e.message).join("; "));
        return json.data;
    }

    const PRODUCT_FIELDS = `
        id title handle description
        featuredImage { url altText }
        variants(first: 50) {
            nodes {
                id title availableForSale
                price { amount currencyCode }
                compareAtPrice { amount currencyCode }
            }
        }`;

    const CART_FIELDS = `
        id checkoutUrl totalQuantity
        cost { subtotalAmount { amount currencyCode } }
        lines(first: 100) {
            nodes {
                id quantity
                cost { totalAmount { amount currencyCode } }
                merchandise {
                    ... on ProductVariant {
                        id title
                        image { url altText }
                        product { title featuredImage { url altText } }
                    }
                }
            }
        }`;

    async function fetchProducts() {
        if (shop.collection) {
            const data = await storefront(
                `query ($handle: String!) {
                    collection(handle: $handle) { products(first: 24) { nodes { ${PRODUCT_FIELDS} } } }
                }`,
                { handle: shop.collection }
            );
            if (!data.collection) throw new Error(`No collection with handle "${shop.collection}"`);
            return data.collection.products.nodes;
        }
        const data = await storefront(
            `query { products(first: 12, sortKey: CREATED_AT, reverse: true) { nodes { ${PRODUCT_FIELDS} } } }`
        );
        return data.products.nodes;
    }

    async function cartMutation(name, args, variables) {
        const data = await storefront(
            `mutation (${args.sig}) { ${name}(${args.call}) { cart { ${CART_FIELDS} } userErrors { message } } }`,
            variables
        );
        const result = data[name];
        if (result.userErrors && result.userErrors.length) throw new Error(result.userErrors[0].message);
        return result.cart;
    }

    function addLine(variantId) {
        const lines = [{ merchandiseId: variantId, quantity: 1 }];
        if (!cart) {
            return cartMutation("cartCreate",
                { sig: "$lines: [CartLineInput!]", call: "input: { lines: $lines }" }, { lines });
        }
        return cartMutation("cartLinesAdd",
            { sig: "$cartId: ID!, $lines: [CartLineInput!]!", call: "cartId: $cartId, lines: $lines" },
            { cartId: cart.id, lines });
    }

    function setLineQuantity(lineId, quantity) {
        if (quantity <= 0) {
            return cartMutation("cartLinesRemove",
                { sig: "$cartId: ID!, $lineIds: [ID!]!", call: "cartId: $cartId, lineIds: $lineIds" },
                { cartId: cart.id, lineIds: [lineId] });
        }
        return cartMutation("cartLinesUpdate",
            { sig: "$cartId: ID!, $lines: [CartLineUpdateInput!]!", call: "cartId: $cartId, lines: $lines" },
            { cartId: cart.id, lines: [{ id: lineId, quantity }] });
    }

    async function restoreCart() {
        let id = null;
        try { id = localStorage.getItem(CART_KEY); } catch (_) { /* storage blocked */ }
        if (!id) return null;
        const data = await storefront(`query ($id: ID!) { cart(id: $id) { ${CART_FIELDS} } }`, { id });
        return data.cart; // null once the cart has been checked out or expired
    }

    // ---------------------------------------------------------------- helpers

    function money(m) {
        if (!m) return "";
        try {
            return new Intl.NumberFormat(undefined, { style: "currency", currency: m.currencyCode }).format(Number(m.amount));
        } catch (_) {
            return `${m.amount} ${m.currencyCode}`;
        }
    }

    function sizedImage(url, width) {
        if (!url) return "";
        try {
            const u = new URL(url);
            u.searchParams.set("width", String(width));
            return u.toString();
        } catch (_) {
            return url;
        }
    }

    function el(tag, attrs, ...children) {
        const node = document.createElement(tag);
        for (const [k, v] of Object.entries(attrs || {})) {
            if (v == null || v === false) continue;
            if (k === "class") node.className = v;
            else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
            else node.setAttribute(k, v === true ? "" : v);
        }
        for (const child of children) {
            if (child == null || child === false) continue;
            node.append(child.nodeType ? child : String(child));
        }
        return node;
    }

    let toastTimer;
    function toast(message) {
        toastEl.textContent = message;
        toastEl.classList.add("show");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2600);
    }

    function trimDescription(text) {
        const clean = (text || "").replace(/\s+/g, " ").trim();
        return clean.length > 120 ? clean.slice(0, 117).trimEnd() + "…" : clean;
    }

    // ---------------------------------------------------------------- products

    function renderProduct(product) {
        const variants = product.variants.nodes;
        const firstAvailable = variants.find((v) => v.availableForSale) || variants[0];
        const single = variants.length === 1;

        const price = el("span", { class: "product-price" });
        const button = el("button", { class: "btn btn-primary btn-block", type: "button" });
        let selected = firstAvailable;

        function sync() {
            price.replaceChildren(money(selected.price));
            const cmp = selected.compareAtPrice;
            if (cmp && Number(cmp.amount) > Number(selected.price.amount)) price.append(" ", el("s", {}, money(cmp)));
            button.textContent = selected.availableForSale ? "Add to cart" : "Sold out";
            button.disabled = !selected.availableForSale;
            button.setAttribute("aria-disabled", String(!selected.availableForSale));
        }

        const select = single ? null : el("select", {
            "aria-label": `Options for ${product.title}`,
            onchange: (e) => { selected = variants.find((v) => v.id === e.target.value); sync(); },
        }, ...variants.map((v) => el("option", { value: v.id, selected: v === selected, disabled: !v.availableForSale },
            v.availableForSale ? v.title : `${v.title} — sold out`)));

        button.addEventListener("click", async () => {
            if (busy || !selected.availableForSale) return;
            busy = true;
            button.textContent = "Adding…";
            try {
                setCart(await addLine(selected.id));
                toast(`Added ${product.title}`);
                openCart();
            } catch (err) {
                console.error(err);
                toast("Couldn't add that. Please try again.");
            } finally {
                busy = false;
                sync();
            }
        });

        sync();

        const img = product.featuredImage;
        return el("article", { class: "product" },
            el("div", { class: "product-media" },
                img ? el("img", { src: sizedImage(img.url, 600), alt: img.altText || product.title, loading: "lazy", width: 600, height: 600 }) : null),
            el("div", { class: "product-body" },
                el("h3", {}, product.title),
                price,
                product.description ? el("p", {}, trimDescription(product.description)) : null,
                el("div", { class: "product-actions" }, select, button)));
    }

    async function loadProducts() {
        live.hidden = false;
        fallback.hidden = true;
        live.replaceChildren(...[0, 1, 2].map(() => el("div", { class: "product product-skeleton", "aria-hidden": "true" })));
        try {
            const products = await fetchProducts();
            if (!products.length) throw new Error("No products returned");
            live.replaceChildren(...products.map(renderProduct));
        } catch (err) {
            console.warn("Shopify products unavailable, showing static merch instead:", err);
            live.hidden = true;
            live.replaceChildren();
            fallback.hidden = false;
        }
    }

    // ---------------------------------------------------------------- cart

    function setCart(next) {
        cart = next;
        try {
            if (cart) localStorage.setItem(CART_KEY, cart.id);
            else localStorage.removeItem(CART_KEY);
        } catch (_) { /* storage blocked: cart lasts for this page view */ }
        renderCart();
    }

    function renderCart() {
        const count = cart ? cart.totalQuantity : 0;
        countEl.textContent = String(count);
        countEl.toggleAttribute("data-zero", count === 0);
        cartButton.setAttribute("aria-label", `Open cart, ${count} item${count === 1 ? "" : "s"}`);

        const lines = cart ? cart.lines.nodes : [];
        if (!lines.length) {
            linesEl.replaceChildren(el("p", { class: "cart-empty" }, "Your cart is empty."));
            subtotalEl.textContent = "—";
            checkoutEl.setAttribute("aria-disabled", "true");
            checkoutEl.href = "#";
            return;
        }

        linesEl.replaceChildren(...lines.map((line) => {
            const m = line.merchandise;
            const img = m.image || (m.product && m.product.featuredImage);
            const change = (delta) => async () => {
                if (busy) return;
                busy = true;
                try { setCart(await setLineQuantity(line.id, line.quantity + delta)); }
                catch (err) { console.error(err); toast("Couldn't update the cart."); }
                finally { busy = false; }
            };
            return el("div", { class: "cart-line" },
                img ? el("img", { src: sizedImage(img.url, 160), alt: "" }) : el("div"),
                el("div", {},
                    el("div", { class: "cart-line-title" }, m.product ? m.product.title : "Item"),
                    m.title && m.title !== "Default Title" ? el("div", { class: "cart-line-variant" }, m.title) : null,
                    el("div", { class: "qty" },
                        el("button", { type: "button", "aria-label": "Decrease quantity", onclick: change(-1) }, "−"),
                        el("span", {}, String(line.quantity)),
                        el("button", { type: "button", "aria-label": "Increase quantity", onclick: change(1) }, "+"))),
                el("div", { class: "cart-line-price" }, money(line.cost.totalAmount)));
        }));
        subtotalEl.textContent = money(cart.cost.subtotalAmount);
        checkoutEl.href = cart.checkoutUrl;
        checkoutEl.removeAttribute("aria-disabled");
    }

    let lastFocus = null;
    function openCart() {
        lastFocus = document.activeElement;
        drawer.classList.add("open");
        drawer.removeAttribute("inert");
        drawer.setAttribute("aria-hidden", "false");
        backdrop.hidden = false;
        document.body.classList.add("cart-locked");
        $("cart-close").focus();
    }
    function closeCart() {
        drawer.classList.remove("open");
        drawer.setAttribute("inert", "");
        drawer.setAttribute("aria-hidden", "true");
        backdrop.hidden = true;
        document.body.classList.remove("cart-locked");
        if (lastFocus) lastFocus.focus();
    }

    cartButton.hidden = false;
    cartButton.addEventListener("click", openCart);
    $("cart-close").addEventListener("click", closeCart);
    backdrop.addEventListener("click", closeCart);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && drawer.classList.contains("open")) closeCart(); });

    // ---------------------------------------------------------------- boot

    renderCart();
    loadProducts();
    restoreCart()
        .then((restored) => setCart(restored))
        .catch((err) => { console.warn("Couldn't restore cart:", err); setCart(null); });
})();
