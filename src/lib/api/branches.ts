import type { Branch } from "@/lib/types";
import { callRpc } from "./client";

export interface BranchForm {
  id?: string;
  name: string;
  phone: string;
  mapUrl: string;
  /** Adding the second place: what the first one is called */
  mainName?: string;
}

/** Empty for a shop with one place */
export function listBranches() {
  return callRpc<{ branches: Branch[]; mine: string | null }>("owner_list_branches");
}

export function saveBranch(f: BranchForm) {
  return callRpc<{ id: string; branches: Branch[] }>("owner_save_branch", {
    p_id: f.id ?? null,
    p_name: f.name,
    p_phone: f.phone,
    p_map_url: f.mapUrl,
    p_main_name: f.mainName ?? null,
  });
}

export function removeBranch(id: string) {
  return callRpc<{ branches: Branch[] }>("owner_remove_branch", { p_id: id });
}

export function setMyBranch(id: string) {
  return callRpc<{ mine: string }>("owner_set_my_branch", { p_id: id });
}

export function moveStaff(memberId: string, branchId: string) {
  return callRpc("owner_update_staff", { p_member_id: memberId, p_branch_id: branchId });
}
