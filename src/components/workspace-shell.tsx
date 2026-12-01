import type { ReactNode } from "react";
import Link from "next/link";
import { signOut } from "@/app/workspace/sign-out";
import { can, type Role } from "@/lib/security/permissions";
import { Brand } from "./brand";
import { Icon } from "./icons";

export function WorkspaceShell({
  companyName,
  companyId,
  role,
  currentSection = "suppliers",
  children,
}: {
  companyName?: string;
  companyId?: string;
  role?: Role;
  currentSection?: "dashboard" | "suppliers" | "documents" | "requirements" | "requests" | "compliance" | "expiry" | "reports" | "settings";
  children: ReactNode;
}) {
  return (
    <div className="app-shell">
      <aside className="app-sidebar">
        <Brand light />
        <div className="sidebar-workspace">
          <span className="sidebar-workspace-icon"><Icon name="building" /></span>
          <span className="sidebar-workspace-copy">
            <small>WORKSPACE</small>
            <strong>{companyName ?? "Your companies"}</strong>
          </span>
        </div>
        <p className="sidebar-label">WORKSPACE</p>
        <nav aria-label="Workspace navigation">
          <Link className={`sidebar-link${companyId ? "" : " active"}`} href="/workspace">
            <Icon name="grid" /> <span>Company workspaces</span>
          </Link>
          {companyId && (
            <Link className={`sidebar-link${currentSection === "dashboard" ? " active" : ""}`} href={`/workspace/${companyId}/dashboard`} aria-current={currentSection === "dashboard" ? "page" : undefined}>
              <Icon name="grid" /> <span>Dashboard</span>
            </Link>
          )}
          {companyId && (
            <Link className={`sidebar-link${currentSection === "suppliers" ? " active" : ""}`} href={`/workspace/${companyId}`} aria-current={currentSection === "suppliers" ? "page" : undefined}>
              <Icon name="users" /> <span>Suppliers</span>
            </Link>
          )}
          {companyId && (
            <Link className={`sidebar-link${currentSection === "documents" ? " active" : ""}`} href={`/workspace/${companyId}/documents`} aria-current={currentSection === "documents" ? "page" : undefined}>
              <Icon name="file" /> <span>Documents</span>
            </Link>
          )}
          {companyId && (
            <Link className={`sidebar-link${currentSection === "requirements" ? " active" : ""}`} href={`/workspace/${companyId}/requirements`} aria-current={currentSection === "requirements" ? "page" : undefined}>
              <Icon name="file" /> <span>Requirements</span>
            </Link>
          )}
          {companyId && (
            <Link className={`sidebar-link${currentSection === "requests" ? " active" : ""}`} href={`/workspace/${companyId}/requests`} aria-current={currentSection === "requests" ? "page" : undefined}>
              <Icon name="file" /> <span>Document requests</span>
            </Link>
          )}
          {companyId && (
            <Link className={`sidebar-link${currentSection === "compliance" ? " active" : ""}`} href={`/workspace/${companyId}/compliance`} aria-current={currentSection === "compliance" ? "page" : undefined}>
              <Icon name="check" /> <span>Compliance</span>
            </Link>
          )}
          {companyId && (
            <Link className={`sidebar-link${currentSection === "expiry" ? " active" : ""}`} href={`/workspace/${companyId}/expiry`} aria-current={currentSection === "expiry" ? "page" : undefined}>
              <Icon name="warning" /> <span>Expiry tracking</span>
            </Link>
          )}
          {companyId && (
            <Link className={`sidebar-link${currentSection === "reports" ? " active" : ""}`} href={`/workspace/${companyId}/reports`} aria-current={currentSection === "reports" ? "page" : undefined}>
              <Icon name="grid" /> <span>Reports</span>
            </Link>
          )}
          {companyId && (
            <Link className={`sidebar-link${currentSection === "settings" ? " active" : ""}`} href={`/workspace/${companyId}/settings`} aria-current={currentSection === "settings" ? "page" : undefined}>
              <Icon name="building" /> <span>Company profile</span>
            </Link>
          )}
          {companyId && role && can(role, "view_workspace") && (
            <Link className="sidebar-link" href={`/workspace/${companyId}/settings#team`}>
              <Icon name="users" /> <span>Team members</span>
            </Link>
          )}
        </nav>
        <div className="sidebar-bottom">
          <span className="sidebar-status"><span /> COMPANY WORKSPACE</span>
          <p>Supplier records, document workflows and compliance in one place.</p>
        </div>
      </aside>
      <div className="app-main">
        <header className="app-topbar">
          <div className="topbar-path"><Link href="/workspace">Workspaces</Link>{companyName && <><Icon name="chevronRight" /><span>{companyName}</span></>}</div>
          <div className="topbar-actions">
            {role && <span className="role-pill">{role.replaceAll("_", " ")}</span>}
            <form action={signOut}><button className="signout-button" type="submit"><Icon name="logout" /> <span>Sign out</span></button></form>
          </div>
        </header>
        <main className="workspace-content">{children}</main>
      </div>
    </div>
  );
}
