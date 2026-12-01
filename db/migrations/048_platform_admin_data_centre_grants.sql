-- The Data Management Centre reads and mutates the full platform-admin
-- allowlist, including ICP programme records introduced after the original
-- platform_admin role migration.

GRANT SELECT, INSERT, UPDATE, DELETE ON
  icp_programme,
  icp_risk_profiles,
  icp_staff_records,
  icp_training_records,
  icp_documents,
  icp_audit_logs,
  icp_corrective_actions,
  icp_whistleblower_reports,
  icp_audit_agent_findings
TO platform_admin;