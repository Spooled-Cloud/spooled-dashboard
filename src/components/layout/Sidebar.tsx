import { useState, useEffect } from 'react';
import { ChevronLeft, ChevronRight, Settings } from 'lucide-react';
import { cn } from '@/lib/utils/cn';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { useShellStore } from '@/stores/shell';
import { useRuntimeFeatures } from '@/lib/hooks/use-runtime-features';
import { enabledNavigation, settingsNavigation, type NavItemConfig } from './navigation';

const SIDEBAR_COLLAPSED_KEY = 'spooled_sidebar_collapsed';

function isNavItemActive(currentPath: string, navHref: string): boolean {
  if (currentPath === navHref) return true;

  if (navHref === '/jobs' && currentPath.startsWith('/jobs/')) {
    return !currentPath.startsWith('/jobs/dlq');
  }

  if (navHref !== '/dashboard' && currentPath.startsWith(navHref + '/')) {
    return true;
  }

  return false;
}

function loadCollapsedState(): boolean {
  try {
    const stored = localStorage.getItem(SIDEBAR_COLLAPSED_KEY);
    return stored === 'true';
  } catch {
    return false;
  }
}

function saveCollapsedState(collapsed: boolean): void {
  try {
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(collapsed));
  } catch {
    // Storage might be disabled
  }
}

interface NavLinkProps {
  item: NavItemConfig;
  isActive: boolean;
  collapsed: boolean;
  onNavigate?: () => void;
}

function NavLink({ item, isActive, collapsed, onNavigate }: NavLinkProps) {
  const linkContent = (
    <a
      href={item.href}
      onClick={onNavigate}
      aria-current={isActive ? 'page' : undefined}
      aria-label={collapsed ? item.label : undefined}
      className={cn(
        'relative flex items-center rounded-md text-sm font-medium transition-colors motion-reduce:transition-none',
        // Fingers need 44 px; a mouse does not.
        'min-h-[44px] focus-visible:ring-2 focus-visible:ring-thread focus-visible:outline-hidden lg:min-h-9',
        isActive
          ? 'bg-sidebar-active text-white'
          : 'text-sidebar-text hover:bg-sidebar-active/50 hover:text-white',
        collapsed ? 'justify-center px-2' : 'gap-3 px-3 py-1.5'
      )}
    >
      {isActive && <span className="menu-bead" aria-hidden="true" />}
      <item.Icon
        className={cn('h-[18px] w-[18px] shrink-0', isActive ? 'text-thread' : 'opacity-80')}
      />
      {!collapsed && (
        <>
          <span className="flex-1 truncate">{item.label}</span>
          {item.badge !== undefined && item.badge > 0 && (
            <span className="flex h-5 min-w-[20px] items-center justify-center rounded-sm px-1.5 text-xs font-medium tabular-nums">
              {item.badge}
            </span>
          )}
        </>
      )}
    </a>
  );

  if (collapsed) {
    return (
      <Tooltip delayDuration={100}>
        <TooltipTrigger asChild>{linkContent}</TooltipTrigger>
        <TooltipContent side="right" sideOffset={8}>
          <span>{item.label}</span>
          {item.badge !== undefined && item.badge > 0 && (
            <span className="ml-2 text-muted-foreground">({item.badge})</span>
          )}
        </TooltipContent>
      </Tooltip>
    );
  }

  return linkContent;
}

interface SidebarNavProps {
  collapsed: boolean;
  currentPath: string;
  navigation: NavItemConfig[];
  onNavigate?: () => void;
}

function SidebarNav({ collapsed, currentPath, navigation, onNavigate }: SidebarNavProps) {
  return (
    <nav className="menu-thread relative flex-1 scrollbar-thin overflow-y-auto p-3">
      <div className="stack-y-0.5">
        {navigation.map((item) => (
          <NavLink
            key={item.href}
            item={item}
            isActive={isNavItemActive(currentPath, item.href)}
            collapsed={collapsed}
            onNavigate={onNavigate}
          />
        ))}
      </div>

      <div className="stack-y-0.5 mt-6">
        {collapsed ? (
          <Tooltip delayDuration={100}>
            <TooltipTrigger asChild>
              <div className="flex justify-center py-2">
                <Settings className="h-4 w-4 text-sidebar-text" />
              </div>
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={8}>
              Settings
            </TooltipContent>
          </Tooltip>
        ) : (
          <h3 className="px-3 pb-2 text-xs font-medium text-sidebar-text/75">Settings</h3>
        )}
        {settingsNavigation.map((item) => (
          <NavLink
            key={item.href}
            item={item}
            isActive={isNavItemActive(currentPath, item.href)}
            collapsed={collapsed}
            onNavigate={onNavigate}
          />
        ))}
      </div>
    </nav>
  );
}

function SidebarBrand({ collapsed }: { collapsed: boolean }) {
  return (
    <div className="flex h-14 shrink-0 items-center px-4 lg:h-16">
      <a
        href="/dashboard"
        className={cn(
          'flex items-center transition-opacity motion-reduce:transition-none',
          collapsed ? 'w-full justify-center' : 'gap-3'
        )}
      >
        <img
          src="/favicon.svg"
          alt="Spooled Logo"
          className={cn(
            'transition-all motion-reduce:transition-none',
            collapsed ? 'h-8 w-8' : 'h-9 w-9'
          )}
        />
        <span
          className={cn(
            'overflow-hidden text-lg font-semibold tracking-tight whitespace-nowrap text-white transition-all motion-reduce:transition-none',
            collapsed ? 'w-0 opacity-0' : 'w-auto opacity-100'
          )}
        >
          Spooled
        </span>
      </a>
    </div>
  );
}

function SidebarCollapseToggle({
  collapsed,
  onToggle,
}: {
  collapsed: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="hidden shrink-0 border-t border-sidebar-border p-3 lg:block">
      {collapsed ? (
        <Tooltip delayDuration={100}>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              onClick={onToggle}
              aria-label="Expand sidebar"
              className="w-full text-sidebar-text hover:bg-sidebar-active hover:text-white"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={8}>
            Expand sidebar
          </TooltipContent>
        </Tooltip>
      ) : (
        <Button
          variant="ghost"
          size="sm"
          onClick={onToggle}
          className="w-full justify-start text-sidebar-text hover:bg-sidebar-active hover:text-white"
        >
          <ChevronLeft className="mr-2 h-4 w-4" />
          <span>Collapse</span>
        </Button>
      )}
    </div>
  );
}

/** `path` comes from the server, so the menu is there with the first paint of a page. */
export function Sidebar({ path }: { path?: string }) {
  const [collapsed, setCollapsed] = useState(false);
  const [currentPath, setCurrentPath] = useState(path ?? '');
  const { mobileNavOpen, setMobileNavOpen } = useShellStore();
  const features = useRuntimeFeatures();
  const navigation = enabledNavigation(features);

  useEffect(() => {
    setCurrentPath(window.location.pathname);
    setCollapsed(loadCollapsedState());
  }, []);

  const handleToggleCollapse = () => {
    const newState = !collapsed;
    setCollapsed(newState);
    saveCollapsedState(newState);
  };

  const closeMobileNav = () => setMobileNavOpen(false);

  return (
    <TooltipProvider>
      {/* Desktop sidebar */}
      <aside
        className={cn(
          'relative hidden shrink-0 flex-col bg-sidebar transition-[width] duration-300 ease-in-out motion-reduce:transition-none lg:flex',
          collapsed ? 'w-[68px]' : 'w-60'
        )}
      >
        <SidebarBrand collapsed={collapsed} />
        <SidebarNav collapsed={collapsed} currentPath={currentPath} navigation={navigation} />
        <SidebarCollapseToggle collapsed={collapsed} onToggle={handleToggleCollapse} />
      </aside>

      {/* Mobile drawer */}
      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent
          side="left"
          className="flex w-[min(18rem,88vw)] flex-col border-0 bg-sidebar p-0 text-white"
        >
          <SheetTitle className="sr-only">Navigation menu</SheetTitle>
          <SheetDescription className="sr-only">
            Links to the dashboard, jobs, queues, workers and settings pages.
          </SheetDescription>
          <SidebarBrand collapsed={false} />
          <SidebarNav
            collapsed={false}
            currentPath={currentPath}
            navigation={navigation}
            onNavigate={closeMobileNav}
          />
        </SheetContent>
      </Sheet>
    </TooltipProvider>
  );
}
