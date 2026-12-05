import { ChevronDown, PanelLeftClose, PanelLeftOpen, Sparkles } from "lucide-react";
import { Link, useLocation } from "react-router";
import { Popover } from "antd";
import { useState } from "react";
import { BrandLogoFrame } from "@/components/brand/brand-logo";

import { SystemAnnouncementCenter } from "@/components/layout/system-announcement-center";
import { WorkspaceAccountMenu } from "@/components/layout/workspace-account-menu";
import { WorkspaceTopBarExtensionSlot } from "@/components/layout/workspace-top-bar-extension";
import { AnimatedThemeToggler } from "@/components/ui/animated-theme-toggler";
import { useThemeStore } from "@/stores/use-theme-store";
import { useUserStore } from "@/stores/use-user-store";
import { useAppearanceStore } from "@/stores/use-appearance-store";
import "@/pages/create/creation-cinematic.css";

const PAGE_TITLES: Record<string, string> = {
    home: "创作",
    create: "创作",
    projects: "短剧制作",
    canvas: "自由画布",
    tasks: "创作历史",
    assets: "资产",
    skills: "技能",
    plugins: "插件",
    settings: "设置",
};

export function WorkspaceTopBar({ sidebarOpen, onToggleSidebar }: { sidebarOpen: boolean; onToggleSidebar: () => void }) {
    const brandName = useAppearanceStore((state) => state.appearance.brandName);
    const theme = useThemeStore((state) => state.theme);
    const setTheme = useThemeStore((state) => state.setTheme);
    const user = useUserStore((state) => state.user);
    const { pathname } = useLocation();
    const home = pathname === "/" || pathname === "/create";
    const [moreOpen, setMoreOpen] = useState(false);
    const slug = pathname.split("/").filter(Boolean)[0];
    const pageTitle = slug ? PAGE_TITLES[slug] || brandName : PAGE_TITLES.home;

    return (
        <header className={`app-workspace-topbar${home ? " is-cinema-home" : ""}`}>
            {home ? <>
                <Link to="/" className="creation-home-brand" aria-label={`${brandName}首页`}>
                    <BrandLogoFrame theme="dark" logoClassName="creation-home-brand-image" fallback={<Sparkles aria-hidden />} />
                    <strong>{brandName}</strong>
                </Link>
                <nav className="creation-home-nav" aria-label="首页主导航">
                    <Link to="/" aria-current="page">首页</Link>
                    <Link to="/projects">短剧制作</Link>
                    <Link to="/canvas">自由画布</Link>
                    <Popover open={moreOpen} onOpenChange={setMoreOpen} trigger="click" placement="bottom" arrow={false} content={
                        <nav className="creation-home-more" aria-label="更多功能" onClick={() => setMoreOpen(false)}>
                            <Link to="/assets">资产</Link>
                            <Link to="/skills">技能</Link>
                            <Link to="/tasks">创作历史</Link>
                            <Link to="/settings">设置</Link>
                        </nav>
                    }>
                        <button type="button" aria-expanded={moreOpen}>更多<ChevronDown aria-hidden /></button>
                    </Popover>
                </nav>
            </> : <>
            <button type="button" className="app-workspace-mobile-menu app-workspace-topbar-icon-button" aria-label={sidebarOpen ? "收起侧栏" : "展开侧栏"} onClick={onToggleSidebar}>
                {sidebarOpen ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
            </button>
            <nav className="app-workspace-topbar-breadcrumb" aria-label="当前位置">
                <Link to="/" className="font-medium text-foreground/65 transition-colors hover:text-foreground">{brandName}</Link>
                <span aria-hidden="true">/</span>
                <span className="truncate font-medium text-foreground">{pageTitle}</span>
            </nav>
            </>}
            <WorkspaceTopBarExtensionSlot />
            <div className="app-workspace-topbar-actions">
                {user ? <SystemAnnouncementCenter userId={user.id} className="app-workspace-topbar-icon-button" autoOpen /> : null}
                <AnimatedThemeToggler className="app-workspace-topbar-icon-button" theme={theme} onThemeChange={setTheme} aria-label="切换主题" />
                <WorkspaceAccountMenu />
            </div>
        </header>
    );
}
