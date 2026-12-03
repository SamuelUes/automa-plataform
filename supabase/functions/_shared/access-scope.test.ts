import {
  AccessScopeError,
  canSeeCase,
  caseVisibilityFilters,
  emailVisibilityFilters,
  levelForRole,
  resolveAccessScope,
  type AccessScope,
} from "./access-scope.ts";
import type { QueryAdapter } from "./query-adapter.ts";

const ORG = "00000000-0000-4000-8000-000000000001";
const USER = "00000000-0000-4000-8000-000000000002";
const DEPT = "00000000-0000-4000-8000-000000000003";
const CONN = "00000000-0000-4000-8000-000000000004";

function scope(overrides: Partial<AccessScope> = {}): AccessScope {
  return { organizationId: ORG, userId: USER, role: "agent", departmentId: DEPT, level: "self", fullName: null, email: null, settings: {}, personalEmailConnectionIds: [CONN], ...overrides };
}

function adapter(user: Record<string, unknown> | null, membership: Record<string, unknown> | null = { user_id: USER, role: "manager", department_id: DEPT, is_active: true }): QueryAdapter {
  return {
    async query(source) {
      if (source === "organization_members") return { data: membership ? [membership] : [] };
      if (source === "users") return { data: user ? [user] : [] };
      if (source === "email_connections") return { data: [{ id: CONN }] };
      return { data: [] };
    },
  };
}

Deno.test("levelForRole maps roles to access levels", () => {
  const levels = ["viewer", "agent", "manager", "admin", "owner"].map(levelForRole).join();
  if (levels !== "self,self,department,organization,organization") throw new Error(levels);
});

Deno.test("resolveAccessScope loads role, department and personal mailboxes", async () => {
  const resolved = await resolveAccessScope(adapter({ id: USER, is_active: true }), ORG, USER);
  if (resolved.level !== "department" || resolved.departmentId !== DEPT || resolved.personalEmailConnectionIds[0] !== CONN) throw new Error("scope incomplete");
});

Deno.test("resolveAccessScope rejects foreign and inactive users", async () => {
  for (const [user, membership, code] of [
    [null, null, "USER_NOT_IN_ORGANIZATION"],
    [{ id: USER, is_active: true }, null, "USER_NOT_IN_ORGANIZATION"],
    [{ id: USER, is_active: false }, { user_id: USER, role: "agent", is_active: true }, "USER_INACTIVE"],
    [{ id: USER, is_active: true }, { user_id: USER, role: "agent", is_active: false }, "USER_INACTIVE"],
  ] as const) {
    try {
      await resolveAccessScope(adapter(user as Record<string, unknown> | null, membership as Record<string, unknown> | null), ORG, USER);
      throw new Error(`expected ${code}`);
    } catch (error) {
      if (!(error instanceof AccessScopeError) || error.code !== code) throw error;
    }
  }
});

Deno.test("case visibility follows the role matrix", () => {
  if (caseVisibilityFilters(scope({ level: "organization" })).length !== 0) throw new Error("organization sees all cases");
  const department = caseVisibilityFilters(scope())[0];
  if (department[1] !== "or" || department[2] !== `department_id.eq.${DEPT},assigned_to.eq.${USER}`) throw new Error("department filter");
  const noDepartment = caseVisibilityFilters(scope({ departmentId: null }))[0];
  if (noDepartment[0] !== "assigned_to" || noDepartment[2] !== USER) throw new Error("user without department sees only assigned cases");
  if (!canSeeCase(scope(), { department_id: DEPT }) || canSeeCase(scope(), { department_id: "other", assigned_to: "other" })) throw new Error("canSeeCase");
});

Deno.test("email visibility never exposes other personal mailboxes", () => {
  const all = String(emailVisibilityFilters(scope())[0][2]);
  if (all !== `email_connection_id.in.(${CONN}),department_id.eq.${DEPT}`) throw new Error(all);
  const personal = String(emailVisibilityFilters(scope(), "personal")[0][2]);
  if (personal.includes("department_id")) throw new Error("personal mailbox filter leaked department mail");
  const admin = String(emailVisibilityFilters(scope({ level: "organization" }), "department")[0][2]);
  if (!admin.includes("department_id.not.is.null") || admin.includes("email_connection_id.in")) throw new Error(admin);
  const none = emailVisibilityFilters(scope({ departmentId: null, personalEmailConnectionIds: [] }))[0];
  if (none[0] !== "id") throw new Error("no mailboxes must match no rows");
});
