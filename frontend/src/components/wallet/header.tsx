import { Bell, ChartNoAxesCombined, History, KeyRound, LogOut, Plus, Settings, Upload, WalletCards } from "lucide-react";
import { DropdownMenu as Menu } from "radix-ui";
import { appTitle } from "@/lib/app-settings";
import { ThemeToggle } from "../theme-toggle";

type Props = {
  progress: boolean;
  toggleProgress: () => void;
  canManage: boolean;
  login: () => void;
  logout: () => void;
  backup: () => void;
  tokens: () => void;
  add: () => void;
  reminders: () => void;
  due: number;
  history: () => void;
  reporting: boolean;
  navigate: (report: boolean) => void;
};
export function Header({
  progress,
  toggleProgress,
  canManage,
  login,
  logout,
  add,
  reminders,
  history,
  backup,
  tokens,
  due,
  reporting,
  navigate,
}: Props) {
  return (
    <header className="site-header">
      <div className="wrap bar">
        <h1 className="brand">
          <WalletCards strokeWidth={1.7} />
          <span>{appTitle}</span>
        </h1>
        {canManage && (
          <nav aria-label="主要导航">
            <button aria-current={!reporting ? "page" : undefined} onClick={() => navigate(false)}>
              <WalletCards />
              <span>我的</span>订阅
            </button>
            <button aria-current={reporting ? "page" : undefined} onClick={() => navigate(true)}>
              <ChartNoAxesCombined />
              <span>支出</span>分析
            </button>
            <button onClick={history}>
              <History />
              <span>续费</span>记录
            </button>
          </nav>
        )}
        <div className="tools">
          <ThemeToggle />
          {canManage ? (
            <>
              <button
                className="icon-button"
                title="提醒中心"
                aria-label={"提醒中心" + (due ? "，" + due + " 项待查看" : "")}
                onClick={reminders}
              >
                <Bell />
              </button>
              <Menu.Root>
                <Menu.Trigger className="icon-button" aria-label="设置">
                  <Settings />
                </Menu.Trigger>
                <Menu.Portal>
                  <Menu.Content className="wallet-menu" align="end" sideOffset={6}>
                    <Menu.CheckboxItem checked={progress} onCheckedChange={toggleProgress}>
                      {progress ? "隐藏" : "显示"}周期线
                    </Menu.CheckboxItem>
                    <Menu.Item onSelect={backup}>
                      <Upload />
                      备份与恢复
                    </Menu.Item>
                    <Menu.Item onSelect={tokens}>
                      <KeyRound />
                      API 令牌
                    </Menu.Item>
                    <Menu.Item onSelect={logout}>
                      <LogOut />
                      退出登录
                    </Menu.Item>
                  </Menu.Content>
                </Menu.Portal>
              </Menu.Root>
              <button className="button primary add" aria-label="添加订阅" onClick={add}>
                <Plus />
                <span>添加订阅</span>
              </button>
            </>
          ) : (
            <button className="button primary" onClick={login}>
              管理员登录
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
