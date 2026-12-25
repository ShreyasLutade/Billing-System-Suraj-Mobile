import { useEffect, useRef, useState } from "react";
import { notePage, pageToRestore, rememberPage } from "../lib/navHistory";
import { createPortal } from "react-dom";
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
  useNavigationType,
} from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeftRight,
  ArrowUp,
  LayoutGrid,
  BarChart3,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  History,
  LogOut,
  Menu,
  Moon,
  Package,
  ReceiptText,
  Settings,
  Sun,
  Trash2,
  Tag,
  Truck,
  Users,
  ShoppingBag,
  Wallet,
  Wrench,
  X,
  Landmark,
  Globe,
} from "lucide-react";
import clsx from "clsx";
import { useAuth } from "../auth/AuthContext";
import { openSectionChooser } from "./SectionGate";
import { BackendIssueNotice } from "./BackendIssueNotice";
import { useTheme } from "../theme/ThemeContext";
import { clearListUiSession } from "../hooks/useSessionState";
import { api } from "../lib/api";
import { useNewOrders } from "../lib/shopOrders";
import { BrandName, BRAND_NAME_TEXT } from "./BrandName";

type NavItem = {
  to: string;
  label: string;
  icon: typeof FilePlus2;
  /** Only highlight on an exact match (section home). */
  end?: boolean;
  /** Sidebar only; left out of the phone bottom bar (reached from a page). */
  desktopOnly?: boolean;
  /** A bill-entry page: tapping its tab again must not wipe what's typed. */
  keepsInput?: boolean;
};

/**
 * Shared layout for both counters: the mobile shop (billing, stock…) and the
 * separate repair desk. Same sidebar, phone header, bottom nav and menus;
 * only the links and the "switch section" item differ.
 */
export function AppShell({ section = "shop" }: { section?: "shop" | "repair" | "acc" }) {
  const isRepair = section === "repair";
  const isAcc = section === "acc";
  const homePath = isRepair ? "/repair" : isAcc ? "/acc" : "/";
  const homeLabel = isRepair ? "New repair" : isAcc ? "Counter" : "New Bill";
  const sectionLabel = isRepair ? "Repair desk" : isAcc ? "Accessories" : "Balaghat";
  const { isAdmin, repairOnly, user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const mainRef = useRef<HTMLElement | null>(null);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [showScrollToTop, setShowScrollToTop] = useState(false);
  const [openDueCount, setOpenDueCount] = useState<number | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const newOrders = useNewOrders(isAdmin && !repairOnly);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement | null>(null);

  // Phones: while the on-screen keyboard is open, hide the bottom tabs and
  // floating buttons (they ride up above the keyboard and cover inputs) and
  // keep the field being typed in visible above the keyboard.
  useEffect(() => {
    const vv = window.visualViewport;
    const root = document.documentElement;
    const isField = (el: Element | null): el is HTMLElement =>
      Boolean(el?.matches?.("input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select, [contenteditable=true]"));
    const reveal = () => {
      const el = document.activeElement;
      if (!isField(el)) return;
      // Inside a pop-up only its own list should move, and only if needed.
      // (scrolling just the pop-up's body: scrollIntoView would also move the
      // page behind it, which makes the pop-up jump on iPhone)
      const body = el.closest(".acc-sheet-body") as HTMLElement | null;
      if (body) {
        const r = el.getBoundingClientRect();
        const b = body.getBoundingClientRect();
        if (r.bottom > b.bottom - 8) body.scrollTop += r.bottom - b.bottom + 14;
        else if (r.top < b.top + 8) body.scrollTop -= b.top - r.top + 14;
        return;
      }
      if (el.closest(".acc-sheet")) return;
      else el.scrollIntoView({ block: "center", behavior: "smooth" });
    };
    let wasOpen = false;
    const update = () => {
      const open = vv ? window.innerHeight - vv.height > 140 : false;
      root.classList.toggle("keyboard-open", open);
      if (open && !wasOpen) window.setTimeout(reveal, 60);
      wasOpen = open;
    };
    const onFocus = (event: FocusEvent) => {
      if (isField(event.target as Element)) window.setTimeout(reveal, 320);
    };
    vv?.addEventListener("resize", update);
    document.addEventListener("focusin", onFocus);
    update();
    return () => {
      vv?.removeEventListener("resize", update);
      document.removeEventListener("focusin", onFocus);
      root.classList.remove("keyboard-open");
    };
  }, []);

  // Sidebar account menu: close on outside click or Escape.
  useEffect(() => {
    if (!userMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!userMenuRef.current?.contains(event.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setUserMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [userMenuOpen]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!user || section !== "shop") return;
    let active = true;
    void api
      .listDues("all")
      .then(({ data }) => {
        if (active) setOpenDueCount(data.count);
      })
      .catch(() => {
        if (active) setOpenDueCount(null);
      });
    return () => {
      active = false;
    };
  }, [user, section]);

  useEffect(() => {
    const markOnline = () => setIsOnline(true);
    const markOffline = () => setIsOnline(false);

    window.addEventListener("online", markOnline);
    window.addEventListener("offline", markOffline);
    return () => {
      window.removeEventListener("online", markOnline);
      window.removeEventListener("offline", markOffline);
    };
  }, []);

  useEffect(() => {
    const node = mainRef.current;
    if (!node) return;

    let ticking = false;

    const handleScroll = () => {
      if (ticking) return;

      ticking = true;
      requestAnimationFrame(() => {
        setShowScrollToTop(node.scrollTop > 160);
        ticking = false;
      });
    };

    handleScroll();
    node.addEventListener("scroll", handleScroll, { passive: true });
    return () => node.removeEventListener("scroll", handleScroll);
  }, []);

  // .babu-main is the scroll container, so the browser won't reset it between
  // routes. Start new pages at the top; keep the position on Back (POP).
  const location = useLocation();
  const navType = useNavigationType();
  // Reopen the app on the page it was closed on (e.g. accessories Dues).
  const restoredRef = useRef(false);
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    const target = pageToRestore(location.pathname);
    if (target) navigate(target, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    rememberPage(location.pathname, location.search);
    notePage(location.pathname, navType);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, location.search]);

  const navigate = useNavigate();
  const navigationType = useNavigationType();
  useEffect(() => {
    if (navigationType === "POP") return;
    mainRef.current?.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [location.pathname, navigationType]);

  function scrollToTop() {
    mainRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }

  const links: NavItem[] = isAcc
    ? [
        { to: "/acc", label: "Counter", icon: LayoutGrid, end: true },
        { to: "/acc/wholesale", label: "Wholesale", icon: ShoppingBag, keepsInput: true },
        { to: "/acc/sales", label: "Bills", icon: ReceiptText },
        { to: "/acc/stock", label: "Stock", icon: Package },
        { to: "/acc/suppliers", label: "Suppliers", icon: Truck },
        { to: "/acc/pending-cost", label: "Pending cost", icon: Tag, desktopOnly: true },
        ...(isAdmin ? [{ to: "/acc/online-shop", label: "Online shop", icon: Globe, desktopOnly: true }] : []),
        { to: "/acc/dues", label: "Dues", icon: Wallet },
        ...(isAdmin ? [{ to: "/acc/analytics", label: "Analytics", icon: BarChart3 }] : []),
        ...(isAdmin ? [{ to: "/acc/loans", label: "Loans", icon: Landmark, desktopOnly: true }] : []),
      ]
    : isRepair
    ? [
        { to: "/repair", label: "New Repair", icon: Wrench, end: true, keepsInput: true },
        { to: "/repair/history", label: "Tracker", icon: History },
        ...(isAdmin
          ? [{ to: "/repair/analytics", label: "Analytics", icon: BarChart3 }]
          : []),
      ]
    : [
        { to: "/", label: "New Bill", icon: FilePlus2, end: true, keepsInput: true },
        { to: "/bills", label: "Bills", icon: ReceiptText },
        ...(isAdmin ? [{ to: "/online-shop", label: "Online shop", icon: Globe, desktopOnly: true }] : []),
        { to: "/dues", label: "Dues", icon: Wallet },
        { to: "/stock", label: "Stock", icon: Package },
        { to: "/suppliers", label: "Suppliers", icon: Truck },
        ...(isAdmin ? [{ to: "/analytics", label: "Analytics", icon: BarChart3 }] : []),
      ];

  const mobileLinks = links.filter((link) => !link.desktopOnly);
  /** Small headings in the desktop sidebar, keyed by the first link of each group. */
  const navGroupStart: Record<string, string> = isAcc
    ? { "/acc": "Sell", "/acc/stock": "Inventory", "/acc/dues": "Money" }
    : {};

  type DrawerItem = { to: string; label: string; icon: typeof Tag; tone: string };
  const drawerGroups: { title: string; items: DrawerItem[] }[] = [
    {
      title: "Business",
      items: [
        ...(isAdmin && !repairOnly ? [{ to: isAcc ? "/acc/online-shop" : "/online-shop", label: "Online shop", icon: Globe, tone: "teal" }] : []),
        ...(isAcc && isAdmin ? [{ to: "/acc/loans", label: "Loans", icon: Landmark, tone: "violet" }] : []),
        ...(isAcc ? [{ to: "/acc/pending-cost", label: "Pending cost", icon: Tag, tone: "amber" }] : []),
        ...(!repairOnly ? [{ to: isAcc ? "/acc/staff" : "/staff", label: "Staff attendance", icon: CalendarCheck, tone: "green" }] : []),
      ],
    },
    {
      title: "Admin",
      items: [
        ...(isAcc ? [{ to: "/acc/settings", label: "Settings", icon: Settings, tone: "slate" }] : []),
        ...(isAdmin && !repairOnly
          ? [
              { to: "/users", label: "Manage users", icon: Users, tone: "sky" },
              { to: "/backup", label: "Restore data", icon: Package, tone: "teal" },
              { to: "/recycle-bin", label: "Recycle bin", icon: Trash2, tone: "red" },
            ]
          : []),
      ],
    },
  ];

  function onMainNavClick() {
    // Header / bottom nav = fresh list. Detail → back keeps search via session.
    clearListUiSession();
  }

  /** Bumped to remount the page: a fresh start of the section's main page. */
  const [pageResetKey, setPageResetKey] = useState(0);

  /**
   * Tab tapped. From a page inside the section (a bill, a product…) the link
   * itself goes back to the section's main page. Tapped again while already
   * on that main page: start it fresh (search, filters, drill-downs cleared)
   * and scroll to the top. Bill-entry pages only scroll, so a half-typed
   * bill isn't lost.
   */
  function onTabClick(event: React.MouseEvent, link: NavItem) {
    onMainNavClick();
    if (location.pathname !== link.to) return;
    event.preventDefault();
    // Pages that keep drill-down levels in history (Counter tiles): step
    // back out of them so the phone's Back doesn't return into them.
    const depth = (location.state as { drillDepth?: number } | null)?.drillDepth ?? 0;
    if (depth > 0) navigate(-depth);
    if (!link.keepsInput) setPageResetKey((key) => key + 1);
    mainRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }

  function confirmLogout() {
    logout();
    window.location.assign("/login");
  }

  return (
    <div className={clsx("babu-shell", sidebarCollapsed && "is-sidebar-collapsed")}>
      <aside className="babu-sidebar">
        <button
          type="button"
          className="babu-sidebar-toggle"
          onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
          aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {sidebarCollapsed ? <ChevronRight /> : <ChevronLeft />}
        </button>
        <Link to={homePath} onClick={onMainNavClick} className="babu-brand" aria-label={`${BRAND_NAME_TEXT} — ${homeLabel}`}>
          <img src="/babu_mobile_icon.svg?v=3" alt="" />
          <span>
            <strong>
              <BrandName />
            </strong>
            <small>{sectionLabel}</small>
          </span>
        </Link>

        <nav className="babu-sidebar-nav" aria-label="Main navigation">
          {links.map((link) => [
            navGroupStart[link.to] ? (
              <span key={`g-${link.to}`} className="babu-nav-group">{navGroupStart[link.to]}</span>
            ) : null,
            <NavLink
              key={link.to}
              to={link.to}
              end={link.end}
              onClick={(event) => onTabClick(event, link)}
              className={({ isActive }) => clsx("babu-nav-link", isActive && "is-active")}
            >
              <i className="babu-nav-ico"><link.icon /></i>
              <span>{link.label}</span>
              {link.to === "/dues" && openDueCount ? (
                <b className="babu-nav-count">{openDueCount}</b>
              ) : null}
              {link.to.endsWith("/online-shop") && newOrders ? <b className="babu-nav-count">{newOrders}</b> : null}
            </NavLink>,
          ])}
        </nav>

        <div className="babu-sidebar-foot">
          <div className="babu-user-menu" ref={userMenuRef}>
            {userMenuOpen ? (
              <div className="babu-user-menu-pop" role="menu" aria-label="Account">
                <div className="babu-dr-profile is-pop">
                  <span className="babu-dr-avatar">
                    {(user?.name || (user?.role === "ADMIN" ? "Admin" : "Staff")).slice(0, 1).toUpperCase()}
                  </span>
                  <div>
                    <strong>{user?.name || (user?.role === "ADMIN" ? "Admin" : "Staff")}</strong>
                    <small>
                      {user?.role === "ADMIN" ? "Admin" : "Staff"}
                      {user?.phone ? ` · ${user.phone}` : ""}
                    </small>
                  </div>
                </div>
                {repairOnly ? null : (
                  <div className="babu-dr-list">
                    <button
                      type="button"
                      role="menuitem"
                      className="babu-dr-row dr-slate"
                      onClick={() => {
                        setUserMenuOpen(false);
                        openSectionChooser();
                      }}
                    >
                      <span className="babu-dr-ico"><ArrowLeftRight /></span>
                      <span className="babu-dr-label">Switch shop</span>
                    </button>
                  </div>
                )}
                {drawerGroups.map((group) => {
                  const items = group.items.filter((item) => !links.some((link) => link.to === item.to));
                  return items.length ? (
                    <section key={group.title} className="babu-dr-group">
                      <h6>{group.title}</h6>
                      <div className="babu-dr-list">
                        {items.map((item) => (
                          <Link
                            key={item.to}
                            to={item.to}
                            role="menuitem"
                            className={clsx("babu-dr-row", `dr-${item.tone}`)}
                            onClick={() => {
                              onMainNavClick();
                              setUserMenuOpen(false);
                            }}
                          >
                            <span className="babu-dr-ico"><item.icon /></span>
                            <span className="babu-dr-label">{item.label}</span>
                          </Link>
                        ))}
                      </div>
                    </section>
                  ) : null;
                })}
                <div className="babu-dr-list">
                  <button type="button" role="menuitem" className="babu-dr-row dr-slate" onClick={toggleTheme}>
                    <span className="babu-dr-ico">{theme === "dark" ? <Sun /> : <Moon />}</span>
                    <span className="babu-dr-label">Dark mode</span>
                    <span className={clsx("babu-dr-toggle", theme === "dark" && "is-on")} aria-hidden><i /></span>
                  </button>
                </div>
                <button
                  type="button"
                  role="menuitem"
                  className="babu-dr-logout"
                  onClick={() => {
                    setUserMenuOpen(false);
                    setShowLogoutConfirm(true);
                  }}
                >
                  <LogOut /> Log out
                </button>
              </div>
            ) : null}
            <button
              type="button"
              className={clsx("babu-user-card babu-user-card-btn", userMenuOpen && "is-open")}
              aria-haspopup="menu"
              aria-expanded={userMenuOpen}
              title="Account options"
              onClick={() => setUserMenuOpen((open) => !open)}
            >
              <span>{(user?.name || (user?.role === "ADMIN" ? "Admin" : "Staff")).slice(0, 1).toUpperCase()}</span>
              <div>
                <strong>{user?.name || (user?.role === "ADMIN" ? "Admin" : "Staff")}</strong>
                <small>{user?.phone || "7581817575"}</small>
              </div>
              <ChevronRight className="babu-user-chevron" aria-hidden />
            </button>
          </div>
        </div>
      </aside>

      <header className="babu-mobile-header">
        <Link to={homePath} onClick={onMainNavClick} className="babu-mobile-brand" aria-label={`${BRAND_NAME_TEXT} — ${homeLabel}`}>
          <img src="/babu_mobile_icon.svg?v=3" alt="" />
          <strong>
            <BrandName />
          </strong>
        </Link>
        <button
          type="button"
          className="babu-mobile-menu-btn babu-mobile-menu-open"
          onClick={() => setMobileMenuOpen(true)}
          aria-label={newOrders ? `Open menu, ${newOrders} new online orders` : "Open menu"}
          aria-expanded={mobileMenuOpen}
        >
          <Menu />
          {newOrders ? <b className="babu-new-orders is-dot">{newOrders}</b> : null}
        </button>
      </header>

      {/* On <body> like the repair pages' bottom bars, so the drawer stays above them. */}
      {createPortal(
        <AnimatePresence>
        {mobileMenuOpen ? (
          <motion.div
            className="babu-drawer-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setMobileMenuOpen(false)}
          >
            <motion.aside
              className="babu-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Menu"
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="babu-drawer-head">
                <div className="babu-brand">
                  <img src="/babu_mobile_icon.svg?v=3" alt="" />
                  <span>
                    <strong>
                      <BrandName />
                    </strong>
                    <small>{sectionLabel}</small>
                  </span>
                </div>
                <button
                  type="button"
                  className="babu-mobile-menu-btn"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close menu"
                >
                  <X />
                </button>
              </div>

              <div className="babu-dr-profile">
                <span className="babu-dr-avatar">
                  {(user?.name || (user?.role === "ADMIN" ? "Admin" : "Staff")).slice(0, 1).toUpperCase()}
                </span>
                <div>
                  <strong>{user?.name || (user?.role === "ADMIN" ? "Admin" : "Staff")}</strong>
                  <small>
                    {user?.role === "ADMIN" ? "Admin" : "Staff"}
                    {user?.phone ? ` · ${user.phone}` : ""}
                  </small>
                </div>
                {repairOnly ? null : (
                  <button
                    type="button"
                    className="babu-dr-switch"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      openSectionChooser();
                    }}
                  >
                    <ArrowLeftRight /> Switch
                  </button>
                )}
              </div>

              {drawerGroups.map((group) =>
                group.items.length ? (
                  <section key={group.title} className="babu-dr-group">
                    <h6>{group.title}</h6>
                    <div className="babu-dr-list">
                      {group.items.map((item) => (
                        <Link
                          key={item.to}
                          to={item.to}
                          className={clsx("babu-dr-row", `dr-${item.tone}`, location.pathname.startsWith(item.to) && "is-active")}
                          onClick={() => {
                            onMainNavClick();
                            setMobileMenuOpen(false);
                          }}
                        >
                          <span className="babu-dr-ico"><item.icon /></span>
                          <span className="babu-dr-label">{item.label}</span>
                          {item.to.endsWith("/online-shop") && newOrders ? <b className="babu-new-orders">{newOrders} new</b> : null}
                          <ChevronRight className="babu-dr-chev" />
                        </Link>
                      ))}
                    </div>
                  </section>
                ) : null,
              )}

              <section className="babu-dr-group">
                <h6>App</h6>
                <div className="babu-dr-list">
                  <button type="button" className="babu-dr-row dr-slate" onClick={toggleTheme}>
                    <span className="babu-dr-ico">{theme === "dark" ? <Sun /> : <Moon />}</span>
                    <span className="babu-dr-label">Dark mode</span>
                    <span className={clsx("babu-dr-toggle", theme === "dark" && "is-on")} aria-hidden><i /></span>
                  </button>
                </div>
              </section>

              <button
                type="button"
                className="babu-dr-logout"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setShowLogoutConfirm(true);
                }}
              >
                <LogOut /> Log out
              </button>
            </motion.aside>
          </motion.div>
        ) : null}
        </AnimatePresence>,
        document.body,
      )}

      <main ref={mainRef} className="babu-main">
        {!isOnline ? <div className="babu-offline-banner">Offline</div> : null}
        <BackendIssueNotice />
        {/* CSS animation (not a transform left in place) so popups inside pages
            aren't trapped below the header and bottom nav. */}
        <div className="babu-page-enter" key={pageResetKey}>
          <Outlet />
        </div>
      </main>

      <nav
        className={clsx("babu-mobile-nav", mobileLinks.length > 6 && "is-crowded")}
        aria-label="Mobile navigation"
        style={{ gridTemplateColumns: `repeat(${mobileLinks.length}, minmax(0, 1fr))` }}
      >
        {mobileLinks.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            end={link.end}
            onClick={(event) => onTabClick(event, link)}
            className={({ isActive }) => clsx("babu-mobile-link", isActive && "is-active")}
          >
            <span className="babu-mobile-icon-wrap">
              <link.icon />
              {link.to === "/dues" && openDueCount ? <b>{openDueCount}</b> : null}
            </span>
            {link.label}
          </NavLink>
        ))}
      </nav>

      <AnimatePresence>
        {/* Accessories pages have their own bottom bars and buttons there. */}
        {showScrollToTop && !isAcc ? (
          <motion.button
            type="button"
            initial={{ opacity: 0, scale: 0.72, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.72, y: 16 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            onClick={scrollToTop}
            className="babu-scroll-top fixed bottom-24 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full border border-white/70 bg-ink-900 text-white shadow-lift transition-[transform,background-color,box-shadow] duration-250 ease-out hover:scale-105 hover:bg-ink-800 dark:border-white/10 dark:bg-tide-400 dark:text-ink-900 md:bottom-6 [body.has-fab_&]:bottom-[10.5rem] md:[body.has-fab_&]:bottom-6"
            aria-label="Scroll to top"
            title="Scroll to top"
          >
            <ArrowUp className="h-5 w-5" />
          </motion.button>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {showLogoutConfirm ? (
          <motion.div
            className="fixed inset-0 z-50 flex items-end justify-center bg-ink-950/45 p-4 sm:items-center dark:bg-black/60"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowLogoutConfirm(false)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="logout-confirm-title"
              className="w-full max-w-md overflow-hidden rounded-3xl border border-white/70 bg-white shadow-lift dark:border-white/10 dark:bg-surface-elevated"
              initial={{ opacity: 0, y: 24, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.98 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 border-b border-ink-100 px-5 py-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-ink-500">
                    Confirm
                  </p>
                  <h2
                    id="logout-confirm-title"
                    className="mt-1 font-display text-xl font-semibold text-ink-900"
                  >
                    Log out?
                  </h2>
                </div>
                <button
                  type="button"
                  className="rounded-xl p-2 text-ink-400 transition hover:bg-ink-50 hover:text-ink-700"
                  onClick={() => setShowLogoutConfirm(false)}
                  aria-label="Close"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <p className="px-5 py-4 text-sm text-ink-600">
                You will need to sign in again with your phone and password to
                continue.
              </p>

              <div className="flex flex-col-reverse gap-2 border-t border-ink-100 px-5 py-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowLogoutConfirm(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={confirmLogout}
                >
                  <LogOut className="h-4 w-4" />
                  Logout
                </button>
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
