// Site configuration. Edit this file, commit, push to main — that's the whole deploy.
//
// SHOPIFY (optional)
//   Leave `domain` empty and the Shop section shows the static merch cards in index.html,
//   which link to Etsy. Fill it in and the Shop section loads live products from Shopify
//   with a cart and Shopify checkout instead.
//
//   1. Shopify admin → Sales channels → add the "Headless" channel → create a storefront.
//   2. Copy its PUBLIC access token (never the private one) into `storefrontToken`.
//      The public token is designed to live in browser code, so committing it is fine.
//   3. Give the storefront the product and cart permissions it asks for.
//   4. `domain` is your *.myshopify.com domain, e.g. "valairan.myshopify.com".
//   5. Optional: put products in a collection (e.g. handle "merch") and set `collection`
//      so only those show here. Empty = the newest 12 products.
//   6. In Shopify, allow valairan.tech under Online Store / Domains or Headless settings
//      if checkout complains about the origin.

window.SITE_CONFIG = {
  shopify: {
    domain: "",
    storefrontToken: "",
    apiVersion: "2026-10",
    collection: "",
  },
  etsy: {
    // Your Etsy shop's front page, e.g. "https://www.etsy.com/shop/YourShopName".
    // Shown as an "Also on Etsy" link under the shop when set.
    shopUrl: "",
  },
};
