BEGIN;

-- 4 rule mẫu theo mục 30: CPU > 90%, RAM > 90%, Disk > 95%, Agent Offline
INSERT INTO alert_rules (name, description, metric, operator, threshold, duration_seconds, severity, created_by)
SELECT v.name, v.descr, v.metric::rule_metric, 'GT'::rule_operator,
       v.threshold, v.dur, v.sev::alert_severity, u.id
  FROM (VALUES
        ('CPU > 90%',     'CPU vượt 90% liên tục 30 giây', 'CPU_USAGE',    90.00, 30, 'HIGH'),
        ('RAM > 90%',     'RAM vượt 90% liên tục 30 giây', 'MEMORY_USAGE', 90.00, 30, 'HIGH'),
        ('Disk > 95%',    'Ổ đĩa vượt 95%',                'DISK_USAGE',   95.00,  0, 'CRITICAL'),
        ('Agent Offline', 'Agent mất kết nối quá 30 giây', 'AGENT_OFFLINE',30.00,  0, 'HIGH')
       ) AS v(name, descr, metric, threshold, dur, sev)
 CROSS JOIN (SELECT id FROM users WHERE username = 'admin') u
ON CONFLICT (name) DO NOTHING;

COMMIT;
