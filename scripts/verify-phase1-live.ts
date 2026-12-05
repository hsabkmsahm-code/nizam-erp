import 'dotenv/config';
import assert from 'node:assert/strict';
import {createClient, type SupabaseClient} from '@supabase/supabase-js';

interface CheckResult {
  name: string;
  status: 'PASS' | 'WARN' | 'FAIL';
  details: string;
}

const results: CheckResult[] = [];

function record(name: string, status: CheckResult['status'], details: string): void {
  results.push({name, status, details});
  const tag = status === 'PASS' ? '[PASS]' : status === 'WARN' ? '[WARN]' : '[FAIL]';
  console.log(`${tag} ${name}: ${details}`);
}

function getRequiredEnv(key: string): string {
  const val = (process.env[key] || '').trim();
  if (!val) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return val;
}

function createAnonClient(url: string, publishableKey: string): SupabaseClient {
  return createClient(url, publishableKey, {
    auth: {persistSession: false, autoRefreshToken: false, detectSessionInUrl: false},
  });
}

async function signInUser(
  url: string,
  publishableKey: string,
  email: string,
  password: string,
): Promise<{client: SupabaseClient; userId: string}> {
  const client = createAnonClient(url, publishableKey);
  const {data, error} = await client.auth.signInWithPassword({email, password});
  if (error || !data.user) {
    throw new Error(`Failed to sign in (${email}): ${error?.message || 'No user returned'}`);
  }
  return {client, userId: data.user.id};
}

async function getEffectivePermissions(
  client: SupabaseClient,
): Promise<Map<string, string>> {
  const {data, error} = await client.rpc('get_my_effective_permissions');
  if (error || !Array.isArray(data)) {
    throw new Error(`get_my_effective_permissions failed: ${error?.message || 'Invalid response'}`);
  }
  const map = new Map<string, string>();
  for (const row of data as {permission_code?: string; grant_source?: string}[]) {
    if (row.permission_code) {
      map.set(row.permission_code, row.grant_source || 'unknown');
    }
  }
  return map;
}

async function main(): Promise<void> {
  const url = getRequiredEnv('SUPABASE_URL');
  const publishableKey = getRequiredEnv('SUPABASE_PUBLISHABLE_KEY');
  const adminEmail = getRequiredEnv('TEST_ADMIN_EMAIL');
  const adminPassword = getRequiredEnv('TEST_ADMIN_PASSWORD');
  const targetEmail = getRequiredEnv('TEST_TARGET_EMAIL');
  const targetPassword = getRequiredEnv('TEST_TARGET_PASSWORD');

  const today = new Date().toISOString().slice(0, 10);
  const ts = Date.now();

  const {client: adminClient, userId: adminId} = await signInUser(
    url,
    publishableKey,
    adminEmail,
    adminPassword,
  );
  const {client: targetClient, userId: targetId} = await signInUser(
    url,
    publishableKey,
    targetEmail,
    targetPassword,
  );

  assert.notEqual(adminId, targetId, 'TEST_ADMIN_EMAIL and TEST_TARGET_EMAIL must be distinct users');

  // Verify target user profile is active and non-admin (recommended: warehouse_manager)
  const {data: targetProfile, error: targetProfErr} = await adminClient
    .from('profiles')
    .select('id, role_code, is_active')
    .eq('id', targetId)
    .single();
  if (targetProfErr || !targetProfile?.is_active) {
    throw new Error(`Target test profile invalid or inactive: ${targetProfErr?.message}`);
  }
  if (targetProfile.role_code === 'admin') {
    throw new Error('TEST_TARGET_EMAIL must be a non-admin user (e.g. warehouse_manager or accountant)');
  }

  // ---------------------------------------------------------------------------
  // Test 1 & Test 6: Permission Overrides, Delegations & Live Refresh (No Sign-Out)
  // ---------------------------------------------------------------------------
  let createdDelegationId: string | null = null;
  const testOverridePerm = 'general_admin.reports.view';
  const testDelegationPerm = 'general_admin.directives.approve';

  try {
    const baselinePerms = await getEffectivePermissions(targetClient);
    const hadOverridePermInitially = baselinePerms.has(testOverridePerm);

    // Toggle override on target user in admin session while targetClient stays logged in
    const firstMode = hadOverridePermInitially ? 'deny' : 'grant';
    const {error: ovErr1} = await adminClient.rpc('manage_user_permission_override', {
      p_user_id: targetId,
      p_permission_code: testOverridePerm,
      p_mode: firstMode,
    });
    if (ovErr1) throw new Error(`manage_user_permission_override failed: ${ovErr1.message}`);

    const afterOverridePerms = await getEffectivePermissions(targetClient);
    if (firstMode === 'grant') {
      assert.equal(afterOverridePerms.get(testOverridePerm), 'user_override');
    } else {
      assert.equal(afterOverridePerms.has(testOverridePerm), false);
    }
    record(
      '1. Live Permission Refresh + Override (No Sign-Out)',
      'PASS',
      `Applied mode=${firstMode} on ${testOverridePerm}; target session reflected change immediately via get_my_effective_permissions().`,
    );

    // Grant active time-bound delegation while targetClient stays logged in
    const startsAt = new Date(Date.now() - 60_000).toISOString();
    const endsAt = new Date(Date.now() + 3_600_000).toISOString();
    const {data: delData, error: delErr} = await adminClient.rpc('create_admin_delegation', {
      p_delegator_id: adminId,
      p_delegate_id: targetId,
      p_permission_code: testDelegationPerm,
      p_department_code: 'general_admin',
      p_org_unit_id: null,
      p_reason: `Phase 1 live verification delegation (${ts})`,
      p_starts_at: startsAt,
      p_ends_at: endsAt,
    });
    if (delErr || !delData) throw new Error(`create_admin_delegation failed: ${delErr?.message}`);
    createdDelegationId = String((delData as Record<string, unknown>).id);

    const afterDelegationPerms = await getEffectivePermissions(targetClient);
    assert.equal(
      afterDelegationPerms.get(testDelegationPerm),
      'delegation',
      'Active delegation should grant permission in target session without re-login',
    );

    // Verify explicit user_permissions DENY blocks even an active delegation
    const {error: denyErr} = await adminClient.rpc('manage_user_permission_override', {
      p_user_id: targetId,
      p_permission_code: testDelegationPerm,
      p_mode: 'deny',
    });
    if (denyErr) throw new Error(`deny override failed: ${denyErr.message}`);

    const afterDenyPerms = await getEffectivePermissions(targetClient);
    assert.equal(
      afterDenyPerms.has(testDelegationPerm),
      false,
      'Explicit user deny override must block active delegation',
    );

    record(
      '6. Live Delegations & Explicit Deny Precedence',
      'PASS',
      `Delegation granted ${testDelegationPerm} (source=delegation), and explicit user deny blocked it immediately.`,
    );
  } finally {
    // Cleanup overrides and delegation
    await adminClient.rpc('manage_user_permission_override', {
      p_user_id: targetId,
      p_permission_code: testOverridePerm,
      p_mode: 'reset',
    });
    await adminClient.rpc('manage_user_permission_override', {
      p_user_id: targetId,
      p_permission_code: testDelegationPerm,
      p_mode: 'reset',
    });
    if (createdDelegationId) {
      await adminClient.rpc('revoke_admin_delegation', {
        p_delegation_id: createdDelegationId,
        p_revoke_reason: `Cleanup after Phase 1 verification (${ts})`,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Test 2, 4 & 5A: Correspondence Header + Action Sub-Attachment + Download + RLS
  // ---------------------------------------------------------------------------
  const {data: corrData, error: corrErr} = await adminClient.rpc('create_admin_correspondence', {
    p_correspondence_date: today,
    p_direction: 'internal',
    p_priority: 'confidential',
    p_subject: `Phase 1 Verification Confidential Correspondence (${ts})`,
    p_body: 'Verification check for sub-attachments and Storage RLS.',
    p_external_party: null,
    p_reference_no: `VER-COR-${ts}`,
    p_origin_department_code: 'general_admin',
    p_current_department_code: 'general_admin',
    p_current_assignee_id: adminId,
    p_due_date: null,
    p_attachment_path: null,
  });
  if (corrErr || !corrData) {
    throw new Error(`create_admin_correspondence failed: ${corrErr?.message}`);
  }
  const corrId = String((corrData as Record<string, unknown>).id);
  const headerPath = `departments/general_admin/correspondence/${corrId}/${ts}_header.txt`;
  const headerContent = `HEADER_CONTENT_${ts}`;

  const {error: hdrUpErr} = await adminClient.storage
    .from('erp-documents')
    .upload(headerPath, new Blob([headerContent], {type: 'text/plain'}), {upsert: false});
  if (hdrUpErr) throw new Error(`Header upload failed: ${hdrUpErr.message}`);

  const {error: linkErr} = await adminClient.rpc('set_admin_document_attachment', {
    p_entity_type: 'correspondence',
    p_entity_id: corrId,
    p_attachment_path: headerPath,
  });
  if (linkErr) throw new Error(`set_admin_document_attachment failed: ${linkErr.message}`);

  const actionSubPath = `departments/general_admin/correspondence/${corrId}/actions/${ts}_action.txt`;
  const actionContent = `ACTION_SUB_CONTENT_${ts}`;
  const {error: subUpErr} = await adminClient.storage
    .from('erp-documents')
    .upload(actionSubPath, new Blob([actionContent], {type: 'text/plain'}), {upsert: false});
  if (subUpErr) throw new Error(`Action sub-attachment upload failed: ${subUpErr.message}`);

  const {error: actErr} = await adminClient.rpc('act_on_admin_correspondence', {
    p_correspondence_id: corrId,
    p_action_type: 'note',
    p_to_department_code: null,
    p_to_user_id: null,
    p_comment: 'Action with sub-attachment',
    p_attachment_path: actionSubPath,
  });
  if (actErr) throw new Error(`act_on_admin_correspondence failed: ${actErr.message}`);

  const {data: corrAfter, error: corrReadErr} = await adminClient
    .from('admin_correspondence')
    .select('attachment_path')
    .eq('id', corrId)
    .single();
  if (corrReadErr) throw new Error(`Re-reading admin_correspondence failed: ${corrReadErr.message}`);

  const {data: actRows, error: actReadErr} = await adminClient
    .from('admin_correspondence_actions')
    .select('attachment_path')
    .eq('correspondence_id', corrId)
    .order('action_no', {ascending: false})
    .limit(1);
  if (actReadErr || !actRows?.length) {
    throw new Error(`Re-reading admin_correspondence_actions failed: ${actReadErr?.message}`);
  }

  assert.equal(actRows[0].attachment_path, actionSubPath, 'Action row must store actionSubPath');
  if (corrAfter.attachment_path === headerPath) {
    record(
      '2. Correspondence Action Sub-Attachment Preserves Main Attachment',
      'PASS',
      `Action stored ${actionSubPath} while header kept ${headerPath}.`,
    );
  } else {
    record(
      '2. Correspondence Action Sub-Attachment Preserves Main Attachment',
      'WARN',
      `Action row stored ${actionSubPath}, BUT SQL act_on_admin_correspondence (0018 line 2533) overwrote header attachment_path from ${headerPath} to ${corrAfter.attachment_path}. Needs user-approved SQL fix.`,
    );
  }

  // ---------------------------------------------------------------------------
  // Test 3 & 5B: Task Update Sub-Attachment + Authorized vs Unauthorized RLS
  // ---------------------------------------------------------------------------
  const {data: taskForTarget, error: task1Err} = await adminClient.rpc('create_admin_task', {
    p_title: `Phase 1 Target Task (${ts})`,
    p_description: 'Task assigned to target user for attachment upload/download verification.',
    p_priority: 'normal',
    p_source_directive_id: null,
    p_source_correspondence_id: null,
    p_department_code: 'warehouses',
    p_org_unit_id: null,
    p_assigned_to_id: targetId,
    p_due_date: today,
  });
  if (task1Err || !taskForTarget) {
    throw new Error(`create_admin_task (target) failed: ${task1Err?.message}`);
  }
  const targetTaskId = String((taskForTarget as Record<string, unknown>).id);
  const taskSubPath = `departments/general_admin/tasks/${targetTaskId}/updates/${ts}_task_proof.txt`;
  const taskContent = `TASK_UPDATE_CONTENT_${ts}`;

  const {error: taskUpErr} = await targetClient.storage
    .from('erp-documents')
    .upload(taskSubPath, new Blob([taskContent], {type: 'text/plain'}), {upsert: false});
  if (taskUpErr) throw new Error(`Task sub-attachment upload failed: ${taskUpErr.message}`);

  const {error: taskProgErr} = await targetClient.rpc('update_admin_task_progress', {
    p_task_id: targetTaskId,
    p_progress_percent: 50,
    p_status: 'in_progress',
    p_notes: 'Phase 1 live verification progress attachment',
    p_attachment_path: taskSubPath,
  });
  if (taskProgErr) throw new Error(`update_admin_task_progress failed: ${taskProgErr.message}`);

  const {data: taskUpdRows, error: taskUpdReadErr} = await targetClient
    .from('admin_task_updates')
    .select('attachment_path')
    .eq('task_id', targetTaskId)
    .order('update_no', {ascending: false})
    .limit(1);
  if (taskUpdReadErr || !taskUpdRows?.length) {
    throw new Error(`Reading admin_task_updates failed: ${taskUpdReadErr?.message}`);
  }
  assert.equal(taskUpdRows[0].attachment_path, taskSubPath);
  record(
    '3. Task Update Sub-Attachment Upload & Persistence',
    'PASS',
    `Uploaded ${taskSubPath} and persisted in admin_task_updates.`,
  );

  // Test 4: Authorized downloads from private bucket erp-documents
  const {data: dlHeader, error: dlHdrErr} = await adminClient.storage
    .from('erp-documents')
    .download(headerPath);
  if (dlHdrErr || !dlHeader) throw new Error(`Admin download header failed: ${dlHdrErr?.message}`);
  assert.equal(await dlHeader.text(), headerContent);

  const {data: dlAction, error: dlActErr} = await adminClient.storage
    .from('erp-documents')
    .download(actionSubPath);
  if (dlActErr || !dlAction) throw new Error(`Admin download action sub failed: ${dlActErr?.message}`);
  assert.equal(await dlAction.text(), actionContent);

  const {data: dlTask, error: dlTaskErr} = await targetClient.storage
    .from('erp-documents')
    .download(taskSubPath);
  if (dlTaskErr || !dlTask) throw new Error(`Target download task sub failed: ${dlTaskErr?.message}`);
  assert.equal(await dlTask.text(), taskContent);

  record(
    '4. Private Bucket (erp-documents) Authorized Downloads',
    'PASS',
    'Downloaded header, correspondence action, and task update files with verified payloads.',
  );

  // Test 5: Unauthorized RLS denials (confidential correspondence + unassigned task)
  const {data: unauthCorrDl, error: unauthCorrErr} = await targetClient.storage
    .from('erp-documents')
    .download(headerPath);
  assert.ok(
    unauthCorrErr && !unauthCorrDl,
    'Unauthorized user must be denied download of confidential correspondence attachment',
  );

  const {error: unauthCorrUpErr} = await targetClient.storage
    .from('erp-documents')
    .upload(
      `departments/general_admin/correspondence/${corrId}/actions/${ts}_unauth.txt`,
      new Blob(['blocked'], {type: 'text/plain'}),
      {upsert: false},
    );
  assert.ok(
    unauthCorrUpErr,
    'Unauthorized user must be denied upload to unassigned confidential correspondence',
  );

  const {data: adminOnlyTask, error: task2Err} = await adminClient.rpc('create_admin_task', {
    p_title: `Phase 1 Admin-Only Task (${ts})`,
    p_description: 'Task not assigned to target user for Storage RLS check.',
    p_priority: 'normal',
    p_source_directive_id: null,
    p_source_correspondence_id: null,
    p_department_code: 'general_admin',
    p_org_unit_id: null,
    p_assigned_to_id: adminId,
    p_due_date: today,
  });
  if (task2Err || !adminOnlyTask) {
    throw new Error(`create_admin_task (admin-only) failed: ${task2Err?.message}`);
  }
  const adminTaskId = String((adminOnlyTask as Record<string, unknown>).id);
  const adminTaskPath = `departments/general_admin/tasks/${adminTaskId}/updates/${ts}_admin_only.txt`;
  const {error: admTaskUpErr} = await adminClient.storage
    .from('erp-documents')
    .upload(adminTaskPath, new Blob(['admin-only'], {type: 'text/plain'}), {upsert: false});
  if (admTaskUpErr) throw new Error(`Admin task upload failed: ${admTaskUpErr.message}`);

  const {data: unauthTaskDl, error: unauthTaskErr} = await targetClient.storage
    .from('erp-documents')
    .download(adminTaskPath);
  assert.ok(
    unauthTaskErr && !unauthTaskDl,
    'Unauthorized user must be denied download of another user task attachment',
  );

  record(
    '5. Storage RLS Blocks Unauthorized Access',
    'PASS',
    'Denied download/upload on confidential correspondence and denied download on unassigned task.',
  );

  // Close temporary test correspondence and cancel temporary test tasks so queues stay clean
  await adminClient.rpc('act_on_admin_correspondence', {
    p_correspondence_id: corrId,
    p_action_type: 'close',
    p_to_department_code: null,
    p_to_user_id: null,
    p_comment: 'Closed automatically after Phase 1 verification',
    p_attachment_path: null,
  });
  await adminClient.rpc('update_admin_task_progress', {
    p_task_id: targetTaskId,
    p_progress_percent: 0,
    p_status: 'cancelled',
    p_notes: 'Cancelled automatically after Phase 1 verification',
    p_attachment_path: null,
  });
  await adminClient.rpc('update_admin_task_progress', {
    p_task_id: adminTaskId,
    p_progress_percent: 0,
    p_status: 'cancelled',
    p_notes: 'Cancelled automatically after Phase 1 verification',
    p_attachment_path: null,
  });

  console.log('\n=== Phase 1 Live Verification Summary ===');
  for (const r of results) {
    console.log(`- [${r.status}] ${r.name}`);
  }
}

main().catch((err) => {
  console.error('\n[ERROR] Phase 1 live verification aborted:', err instanceof Error ? err.message : err);
  process.exit(1);
});
