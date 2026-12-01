// General page behaviour: mobile menu, reveal-on-scroll, footer year.
document.documentElement.classList.add("js");

(function () {
    const menuButton = document.getElementById("menu-button");
    const nav = document.getElementById("site-nav");

    function setMenu(open) {
        nav.classList.toggle("open", open);
        menuButton.setAttribute("aria-expanded", String(open));
    }
    menuButton.addEventListener("click", () => setMenu(!nav.classList.contains("open")));
    nav.addEventListener("click", (e) => { if (e.target.closest("a")) setMenu(false); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") setMenu(false); });

    // Reveal sections as they scroll into view.
    const reveals = document.querySelectorAll(".reveal");
    if ("IntersectionObserver" in window) {
        const io = new IntersectionObserver((entries) => {
            for (const entry of entries) {
                if (entry.isIntersecting) {
                    entry.target.classList.add("in");
                    io.unobserve(entry.target);
                }
            }
        }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
        reveals.forEach((el) => io.observe(el));
    } else {
        reveals.forEach((el) => el.classList.add("in"));
    }

    const year = document.getElementById("year");
    if (year) year.textContent = new Date().getFullYear();
})();
