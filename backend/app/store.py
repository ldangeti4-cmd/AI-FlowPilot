"""In-memory AutoSys job store, JIL generator, failure simulator, and manual-trigger agent logic."""
from __future__ import annotations

import asyncio
import random
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from . import config, skills

_rng = random.Random(20261104)
_now = lambda: datetime.now(timezone.utc)
_run_seq = 10480


def _id() -> str:
    return uuid.uuid4().hex[:10]


def _next_run_num() -> int:
    global _run_seq
    _run_seq += 1
    return _run_seq


def _build_jil(job: dict[str, Any]) -> str:
    lines = [
        f"/* ----------------- {job['name']} ----------------- */",
        f"insert_job: {job['name']}   job_type: {job['job_type']}",
    ]
    if job.get("box_name"):
        lines.append(f"box_name: {job['box_name']}")
    if job.get("command"):
        if job["job_type"] == "FW":
            lines.append(f"watch_file: {job['command']}")
        lines.append(f"command: {job['command']}")
    lines.append(f"machine: {job['machine']}")
    lines.append(f"owner: {job['owner']}")
    lines.append("permission: gx,ge,wx")
    lines.append("date_conditions: 1")
    lines.append(f"days_of_week: {job.get('days_of_week', 'mo,tu,we,th,fr')}")
    if job.get("schedule"):
        lines.append(f"start_times: \"{job['schedule']}\"")
    if job.get("condition"):
        lines.append(f"condition: {job['condition']}")
    lines.append(f"description: \"{job['description']}\"")
    lines.append(f"std_out_file: \"{job['std_out_file']}\"")
    lines.append(f"std_err_file: \"{job['std_err_file']}\"")
    lines.append(f"max_run_alarm: {job['max_run_alarm']}")
    lines.append(f"alarm_if_fail: {1 if job.get('alarm_if_fail', True) else 0}")
    lines.append(f"profile: \"{job['profile']}\"")
    return "\n".join(lines)


FLOWS: list[dict[str, Any]] = [
    {
        "id": "job_711_box",
        "name": "711_MOMUAT_FIN_SETTLEMENT_BOX",
        "box_name": None,
        "job_type": "BOX",
        "command": "/opt/autosys/bin/box_controller --box 711_MOMUAT_FIN_SETTLEMENT_BOX",
        "machine": "sei-momuat-batch-01.7-11.com",
        "owner": "svc_momuat@7-11.com",
        "condition": None,
        "description": "7-Eleven MOMUAT Parent Box orchestrating Cash Reconciliation (MOM-I-007), SuperFleet GL Settlement, and WorldPay EMAF Settlement",
        "trigger": "schedule",
        "schedule": "0 5 * * *",
        "days_of_week": "mo,tu,we,th,fr,sa,su",
        "max_run_alarm": 120,
        "alarm_if_fail": True,
        "profile": "/etc/autosys/profiles/711_momuat.profile",
        "std_out_file": "/var/log/autosys/711_MOMUAT_FIN_SETTLEMENT_BOX.out",
        "std_err_file": "/var/log/autosys/711_MOMUAT_FIN_SETTLEMENT_BOX.err",
        "status": "active",
        "autosys_status": "SU",
        "last_exit_code": 0,
        "default_duration_ms": 573000,
    },
    {
        "id": "job_711_cash",
        "name": "711_MOMUAT_MOM-I-007_CASH_CMD",
        "box_name": "711_MOMUAT_FIN_SETTLEMENT_BOX",
        "job_type": "CMD",
        "command": "/opt/711/momuat/bin/mom_i_007_cash_cmd.sh --env UAT --db MOMUATDB",
        "machine": "sei-momuat-batch-01.7-11.com",
        "owner": "svc_momuat@7-11.com",
        "condition": None,
        "description": "7-Eleven MOM-I-007 Store Cash & Safe Tender interface loading daily store cash totals into MOMUAT database",
        "trigger": "schedule",
        "schedule": "15 5 * * *",
        "days_of_week": "mo,tu,we,th,fr,sa,su",
        "max_run_alarm": 30,
        "alarm_if_fail": True,
        "profile": "/etc/autosys/profiles/711_momuat.profile",
        "std_out_file": "/var/log/autosys/711_MOMUAT_MOM-I-007_CASH_CMD.out",
        "std_err_file": "/var/log/autosys/711_MOMUAT_MOM-I-007_CASH_CMD.err",
        "status": "active",
        "autosys_status": "RU",
        "last_exit_code": 0,
        "default_duration_ms": 134000,
    },
    {
        "id": "job_711_superfleet",
        "name": "711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD",
        "box_name": "711_MOMUAT_FIN_SETTLEMENT_BOX",
        "job_type": "CMD",
        "command": "/opt/711/momuat/bin/superfleet_gl_settlement.sh --file /data/momuat/inbound/SUPERFLEET_GL_SETTLEMENT.dat",
        "machine": "sei-momuat-batch-02.7-11.com",
        "owner": "svc_momuat@7-11.com",
        "condition": "s(711_MOMUAT_MOM-I-007_CASH_CMD)",
        "description": "7-Eleven SuperFleet Fuel Card General Ledger Settlement file validation and MOM journal loader",
        "trigger": "condition",
        "schedule": "s(711_MOMUAT_MOM-I-007_CASH_CMD)",
        "days_of_week": "mo,tu,we,th,fr,sa,su",
        "max_run_alarm": 45,
        "alarm_if_fail": True,
        "profile": "/etc/autosys/profiles/711_momuat.profile",
        "std_out_file": "/var/log/autosys/711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD.out",
        "std_err_file": "/var/log/autosys/711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD.err",
        "status": "active",
        "autosys_status": "RU",
        "last_exit_code": 0,
        "default_duration_ms": 342000,
    },
    {
        "id": "job_711_worldpay",
        "name": "711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000",
        "box_name": "711_MOMUAT_FIN_SETTLEMENT_BOX",
        "job_type": "CMD",
        "command": "/opt/711/momuat/bin/worldpay_emaf_loader.sh --file /data/momuat/inbound/WORLDPAY_EMAF_12102026093000.dat",
        "machine": "sei-momuat-pay-01.7-11.com",
        "owner": "svc_momuat_pay@7-11.com",
        "condition": "s(711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD)",
        "description": "7-Eleven WorldPay EMAF Electronic Merchant Activity File parser and store payment settlement loader",
        "trigger": "schedule",
        "schedule": "30 9 * * *",
        "days_of_week": "mo,tu,we,th,fr,sa,su",
        "max_run_alarm": 30,
        "alarm_if_fail": True,
        "profile": "/etc/autosys/profiles/711_momuat.profile",
        "std_out_file": "/var/log/autosys/711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000.out",
        "std_err_file": "/var/log/autosys/711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000.err",
        "status": "active",
        "autosys_status": "RU",
        "last_exit_code": 0,
        "default_duration_ms": 97000,
    },
    {
        "id": "job_711_cash_sim01",
        "name": "711_MOMUAT_MOM-I-007_CASH_CMD_SIM01",
        "box_name": "711_MOMUAT_SIM01_BENCHMARK_BOX",
        "job_type": "CMD",
        "command": "/opt/711/momuat/bin/mom_i_007_cash_cmd.sh --env UAT --db MOMUATDB",
        "machine": "sei-momuat-sim-01.7-11.com",
        "owner": "svc_momuat@7-11.com",
        "condition": None,
        "description": "SIM01 Verified Run — MOM-I-007 Cash Reconciliation completed with Status SUCCESS, Exit Code 0, Runtime 2m 14s",
        "trigger": "schedule",
        "schedule": "15 5 * * *",
        "days_of_week": "mo,tu,we,th,fr,sa,su",
        "max_run_alarm": 30,
        "alarm_if_fail": True,
        "profile": "/etc/autosys/profiles/711_momuat.profile",
        "std_out_file": "/var/log/autosys/711_MOMUAT_MOM-I-007_CASH_CMD_SIM01.out",
        "std_err_file": "/var/log/autosys/711_MOMUAT_MOM-I-007_CASH_CMD_SIM01.err",
        "status": "active",
        "autosys_status": "SU",
        "last_exit_code": 0,
        "default_duration_ms": 134000,
    },
    {
        "id": "job_711_superfleet_sim01",
        "name": "711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD_SIM01",
        "box_name": "711_MOMUAT_SIM01_BENCHMARK_BOX",
        "job_type": "CMD",
        "command": "/opt/711/momuat/bin/superfleet_gl_settlement.sh --env UAT --file /data/momuat/inbound/SUPERFLEET_GL_SETTLEMENT_SIM01.dat",
        "machine": "sei-momuat-sim-01.7-11.com",
        "owner": "svc_momuat@7-11.com",
        "condition": "s(711_MOMUAT_MOM-I-007_CASH_CMD_SIM01)",
        "description": "SIM01 Verified Run — SuperFleet GL Settlement (post ^M strip) completed with Status SUCCESS, Exit Code 0, Runtime 5m 42s",
        "trigger": "condition",
        "schedule": "s(711_MOMUAT_MOM-I-007_CASH_CMD_SIM01)",
        "days_of_week": "mo,tu,we,th,fr,sa,su",
        "max_run_alarm": 45,
        "alarm_if_fail": True,
        "profile": "/etc/autosys/profiles/711_momuat.profile",
        "std_out_file": "/var/log/autosys/711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD_SIM01.out",
        "std_err_file": "/var/log/autosys/711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD_SIM01.err",
        "status": "active",
        "autosys_status": "SU",
        "last_exit_code": 0,
        "default_duration_ms": 342000,
    },
    {
        "id": "job_711_worldpay_sim01",
        "name": "711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000_SIM01",
        "box_name": "711_MOMUAT_SIM01_BENCHMARK_BOX",
        "job_type": "CMD",
        "command": "/opt/711/momuat/bin/worldpay_emaf_loader.sh --env UAT --file /data/momuat/inbound/WORLDPAY_EMAF_12102026093000_SIM01.dat",
        "machine": "sei-momuat-sim-01.7-11.com",
        "owner": "svc_momuat_pay@7-11.com",
        "condition": "s(711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD_SIM01)",
        "description": "SIM01 Verified Run — WorldPay EMAF Settlement (post invalid record grep removal) completed with Status SUCCESS, Exit Code 0, Runtime 1m 37s",
        "trigger": "schedule",
        "schedule": "30 9 * * *",
        "days_of_week": "mo,tu,we,th,fr,sa,su",
        "max_run_alarm": 30,
        "alarm_if_fail": True,
        "profile": "/etc/autosys/profiles/711_momuat.profile",
        "std_out_file": "/var/log/autosys/711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000_SIM01.out",
        "std_err_file": "/var/log/autosys/711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000_SIM01.err",
        "status": "active",
        "autosys_status": "SU",
        "last_exit_code": 0,
        "default_duration_ms": 97000,
    },
    {
        "id": "job_store_credit",
        "name": "RTL_STORE_CREDIT_MONITOR_CMD",
        "box_name": "RETAIL_STORE_CREDIT_BOX",
        "job_type": "CMD",
        "command": "sqlcmd -S sei-retail-dwh.7-11.com -d RetailDWH -Q 'EXEC dbo.usp_LoadStoreCredit' && /opt/711/retail/bin/store_credit_rag_agent.py --validate",
        "machine": "sei-retail-dwh-01.7-11.com",
        "owner": "svc_retail_credit@7-11.com",
        "condition": "s(SALES_DEALS_DATA_LOAD_JOB)",
        "description": "Store Credit Monitoring Agent — translates plain-English questions into safe read-only SQL against Retail DWH (Sales, Deals, Store, ItemMaster, ItemLocation, DealStoreCredit) and researches uncalculated store credits on active sales & deals",
        "trigger": "schedule",
        "schedule": "30 * * * *",
        "days_of_week": "mo,tu,we,th,fr,sa,su",
        "max_run_alarm": 30,
        "alarm_if_fail": True,
        "profile": "/etc/autosys/profiles/retail_store_credit.profile",
        "std_out_file": "/var/log/autosys/RTL_STORE_CREDIT_MONITOR_CMD.out",
        "std_err_file": "/var/log/autosys/RTL_STORE_CREDIT_MONITOR_CMD.err",
        "status": "active",
        "autosys_status": "SU",
        "last_exit_code": 0,
        "default_duration_ms": 56000,
    },
]

for _f in FLOWS:
    _f["jil"] = _build_jil(_f)

STEPS = ["condition-check", "profile-source", "agent-dispatch", "command-exec", "post-audit"]

JOB_FAILURE_CATALOG: dict[str, dict[str, Any]] = {
    "job_711_cash": {
        "exit_code": 12,
        "signal": None,
        "severity": "high",
        "title": "711_MOMUAT_MOM-I-007_CASH_CMD: Network Connectivity Error / DB Connectivity Error",
        "error": "Network Connectivity Error / DB Connectivity Error",
        "root_cause": (
            "Job 711_MOMUAT_MOM-I-007_CASH_CMD failed due to a Network Connectivity Error / DB Connectivity Error "
            "when establishing an Oracle OCI/JDBC session from sei-momuat-batch-01.7-11.com to MOMUATDB:1521/MOMUAT_SVC "
            "(ORA-12170: TNS:Connect timeout occurred / TCP socket reset). A transient firewall VIP failover dropped active "
            "database connections during MOM-I-007 daily store cash tender ingestion."
        ),
        "suggested_action": "Verify network route & DB listener reachability (tnsping MOMUATDB), reset stale DB connection pool, and re-run 711_MOMUAT_MOM-I-007_CASH_CMD (expected runtime 2m 14s).",
        "std_out": (
            "[05:15:01 UTC] CAUAJM_I_40245 EVENT: CHANGE_STATUS STATUS: RUNNING JOB: 711_MOMUAT_MOM-I-007_CASH_CMD MACHINE: sei-momuat-batch-01.7-11.com\n"
            "[05:15:02 UTC] Sourcing profile /etc/autosys/profiles/711_momuat.profile (ORACLE_SID=MOMUATDB)\n"
            "[05:15:04 UTC] Staging 7-Eleven POS store cash & safe tender batch MOM-I-007 (4,812 stores)\n"
            "[05:15:09 UTC] Opening connection to jdbc:oracle:thin:@//momuat-db-vip.7-11.com:1521/MOMUAT_SVC..."
        ),
        "std_err": (
            "[05:15:39 UTC] ERROR [mom_i_007_cash_cmd] Network Connectivity Error / DB Connectivity Error: IO Error: The Network Adapter could not establish the connection (ORA-12170: TNS:Connect timeout occurred to momuat-db-vip.7-11.com:1521)\n"
            "[05:15:40 UTC] FATAL: Unable to acquire DB connection after 3 retries. Aborting MOM-I-007 cash load.\n"
            "CAUAJM_E_10156 Job 711_MOMUAT_MOM-I-007_CASH_CMD terminated with exit code 12."
        ),
        "telemetry": {"cpu_pct": 34, "mem_pct": 52, "disk_tmp_pct": 28, "load_avg": "1.45, 1.30, 1.18"},
        "actions": [
            {
                "label": "Verify DB Listener, Reset Connection Pool & Re-run Job",
                "command": "tnsping MOMUAT_SVC && /opt/711/momuat/bin/db_pool_reset.sh --db MOMUATDB && sendevent -E FORCE_STARTJOB -J 711_MOMUAT_MOM-I-007_CASH_CMD",
                "event_type": "REMEDIATION_SCRIPT",
                "risk": "low",
                "rationale": "Validates network & TNS listener reachability to MOMUATDB, flushes broken socket descriptors, and restarts 711_MOMUAT_MOM-I-007_CASH_CMD (SIM01 verified runtime: 2m 14s, exit 0).",
            },
            {
                "label": "Force Start 711_MOMUAT_MOM-I-007_CASH_CMD",
                "command": "sendevent -E FORCE_STARTJOB -J 711_MOMUAT_MOM-I-007_CASH_CMD",
                "event_type": "FORCE_STARTJOB",
                "risk": "low",
                "rationale": "Dispatches an immediate AutoSys retry once network and DB connectivity are confirmed healthy.",
            },
            {
                "label": "Hold Downstream SuperFleet GL Settlement",
                "command": "sendevent -E JOB_ON_HOLD -J 711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD",
                "event_type": "JOB_ON_HOLD",
                "risk": "low",
                "rationale": "Holds downstream settlement job until MOM-I-007 store cash load succeeds.",
            },
        ],
    },
    "job_711_cash_sim01": {
        "exit_code": 12,
        "signal": None,
        "severity": "high",
        "title": "711_MOMUAT_MOM-I-007_CASH_CMD_SIM01: Network Connectivity Error / DB Connectivity Error",
        "error": "Network Connectivity Error / DB Connectivity Error",
        "root_cause": (
            "Job 711_MOMUAT_MOM-I-007_CASH_CMD failed due to a Network Connectivity Error / DB Connectivity Error "
            "when establishing an Oracle OCI/JDBC session from sei-momuat-batch-01.7-11.com to MOMUATDB:1521/MOMUAT_SVC "
            "(ORA-12170: TNS:Connect timeout occurred / TCP socket reset). In SIM01 verification, resetting the DB connection pool "
            "resolved the error with Status SUCCESS, Exit Code 0, and Runtime 2m 14s."
        ),
        "suggested_action": "Verify network route & DB listener reachability (tnsping MOMUATDB), reset stale DB connection pool, and re-run 711_MOMUAT_MOM-I-007_CASH_CMD_SIM01 (runtime 2m 14s).",
        "std_out": (
            "[05:15:01 UTC] CAUAJM_I_40245 EVENT: CHANGE_STATUS STATUS: RUNNING JOB: 711_MOMUAT_MOM-I-007_CASH_CMD_SIM01 MACHINE: sei-momuat-sim-01.7-11.com\n"
            "[05:15:02 UTC] Sourcing profile /etc/autosys/profiles/711_momuat.profile (ORACLE_SID=MOMUATDB)\n"
            "[05:15:09 UTC] Opening connection to jdbc:oracle:thin:@//momuat-db-vip.7-11.com:1521/MOMUAT_SVC..."
        ),
        "std_err": (
            "[05:15:39 UTC] ERROR [mom_i_007_cash_cmd] Network Connectivity Error / DB Connectivity Error (ORA-12170)\n"
            "CAUAJM_E_10156 Job 711_MOMUAT_MOM-I-007_CASH_CMD_SIM01 terminated with exit code 12."
        ),
        "telemetry": {"cpu_pct": 34, "mem_pct": 52, "disk_tmp_pct": 28, "load_avg": "1.45, 1.30, 1.18"},
        "actions": [
            {
                "label": "Verify DB Listener, Reset Connection Pool & Re-run SIM01",
                "command": "tnsping MOMUAT_SVC && /opt/711/momuat/bin/db_pool_reset.sh --db MOMUATDB && sendevent -E FORCE_STARTJOB -J 711_MOMUAT_MOM-I-007_CASH_CMD_SIM01",
                "event_type": "REMEDIATION_SCRIPT",
                "risk": "low",
                "rationale": "Restores DB connectivity and completes SIM01 run in 2m 14s with Exit Code 0.",
            },
        ],
    },
    "job_711_superfleet": {
        "exit_code": 2,
        "signal": None,
        "severity": "high",
        "title": "711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD: Invalid Input file. File Load Error. Input file not complied with Specification.",
        "error": "Invalid Input file. File Load Error. Input file not complied with Specification.",
        "root_cause": (
            "Invalid Input file. File Load Error. Input file not complied with Specification. "
            "The inbound SuperFleet GL settlement file (/data/momuat/inbound/SUPERFLEET_GL_SETTLEMENT.dat) contains trailing "
            "DOS carriage-return (^M / 0x0D) special characters at the end of the file/lines, which violates the MOM GL loader schema specification.\n\n"
            "**Mitigation:** Look for any special character at the end of the file (`^M`) character. Strip the character and process it."
        ),
        "suggested_action": "Look for any special character at the end of the file (^M) character. Strip the character and process it.",
        "std_out": (
            "[06:00:01 UTC] CAUAJM_I_40245 EVENT: CHANGE_STATUS STATUS: RUNNING JOB: 711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD MACHINE: sei-momuat-batch-02.7-11.com\n"
            "[06:00:02 UTC] Reading input file /data/momuat/inbound/SUPERFLEET_GL_SETTLEMENT.dat (18,940 records)\n"
            "[06:00:04 UTC] Validating header & trailer record format against MOM_SUPERFLEET_GL_SPEC_v4.2..."
        ),
        "std_err": (
            "[06:00:05 UTC] ERROR [superfleet_gl_settlement] Invalid Input file. File Load Error. Input file not complied with Specification.\n"
            "[06:00:05 UTC] DETAIL: Illegal control character 0x0D (^M) detected at byte offset 1,492,018 (end-of-file trailer record). Expected LF (0x0A).\n"
            "CAUAJM_E_10156 Job 711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD terminated with exit code 2."
        ),
        "telemetry": {"cpu_pct": 41, "mem_pct": 58, "disk_tmp_pct": 36, "load_avg": "1.92, 1.75, 1.50"},
        "actions": [
            {
                "label": "Strip Trailing ^M Character from Input File & Process It",
                "command": "cat -A /data/momuat/inbound/SUPERFLEET_GL_SETTLEMENT.dat | tail -n 5 && sed -i 's/\\r$//' /data/momuat/inbound/SUPERFLEET_GL_SETTLEMENT.dat && sendevent -E FORCE_STARTJOB -J 711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD",
                "event_type": "REMEDIATION_SCRIPT",
                "risk": "low",
                "rationale": "Look for any special character at the end of the file (^M) character, strip the ^M character using sed/dos2unix, and re-process 711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD (SIM01 verified runtime: 5m 42s, exit 0).",
            },
            {
                "label": "Force Start 711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD",
                "command": "sendevent -E FORCE_STARTJOB -J 711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD",
                "event_type": "FORCE_STARTJOB",
                "risk": "low",
                "rationale": "Re-runs SuperFleet GL Settlement job after input file specification compliance is restored.",
            },
        ],
    },
    "job_711_superfleet_sim01": {
        "exit_code": 2,
        "signal": None,
        "severity": "high",
        "title": "711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD_SIM01: Invalid Input file. File Load Error. Input file not complied with Specification.",
        "error": "Invalid Input file. File Load Error. Input file not complied with Specification.",
        "root_cause": (
            "Invalid Input file. File Load Error. Input file not complied with Specification. "
            "Trailing special character (`^M`) at the end of the file caused schema validation failure.\n\n"
            "**Mitigation:** Look for any special character at the end of the file (`^M`) character. Strip the character and process it (SIM01 verified: Status SUCCESS, Exit Code 0, Runtime 5m 42s)."
        ),
        "suggested_action": "Look for any special character at the end of the file (^M) character. Strip the character and process it.",
        "std_out": (
            "[06:00:01 UTC] CAUAJM_I_40245 EVENT: CHANGE_STATUS STATUS: RUNNING JOB: 711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD_SIM01 MACHINE: sei-momuat-sim-01.7-11.com\n"
            "[06:00:02 UTC] Reading input file /data/momuat/inbound/SUPERFLEET_GL_SETTLEMENT_SIM01.dat (18,940 records)"
        ),
        "std_err": (
            "[06:00:05 UTC] ERROR [superfleet_gl_settlement] Invalid Input file. File Load Error. Input file not complied with Specification.\n"
            "CAUAJM_E_10156 Job 711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD_SIM01 terminated with exit code 2."
        ),
        "telemetry": {"cpu_pct": 41, "mem_pct": 58, "disk_tmp_pct": 36, "load_avg": "1.92, 1.75, 1.50"},
        "actions": [
            {
                "label": "Strip Trailing ^M Character from SIM01 File & Process It",
                "command": "sed -i 's/\\r$//' /data/momuat/inbound/SUPERFLEET_GL_SETTLEMENT_SIM01.dat && sendevent -E FORCE_STARTJOB -J 711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD_SIM01",
                "event_type": "REMEDIATION_SCRIPT",
                "risk": "low",
                "rationale": "Strips ^M character at the end of the file and processes SIM01 in 5m 42s with Exit Code 0.",
            },
        ],
    },
    "job_711_worldpay": {
        "exit_code": 65,
        "signal": None,
        "severity": "high",
        "title": "711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000: Failed because of Invalid Data. Found Character where Numeric is expected",
        "error": "Failed because of Invalid Data. Found Character where Numeric is expected",
        "root_cause": (
            "Failed because of Invalid Data. Found Character where Numeric is expected. "
            "During WorldPay EMAF settlement file parsing (/data/momuat/inbound/WORLDPAY_EMAF_12102026093000.dat), "
            "record line 1482 (Store #24109, MerchID 7110024109) contained alphabetic characters ('00004250A99') in fixed-width numeric field "
            "SETTLEMENT_AMT (cols 64-75).\n\n"
            "**Mitigation:** Find out the record details, grep the file and remove the record and continue processing."
        ),
        "suggested_action": "Find out the record details, grep the file and remove the record and continue processing.",
        "std_out": (
            "[09:30:01 UTC] CAUAJM_I_40245 EVENT: CHANGE_STATUS STATUS: RUNNING JOB: 711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000 MACHINE: sei-momuat-pay-01.7-11.com\n"
            "[09:30:02 UTC] Parsing WorldPay EMAF batch file /data/momuat/inbound/WORLDPAY_EMAF_12102026093000.dat\n"
            "[09:30:18 UTC] Processed 1,481 / 9,620 settlement records..."
        ),
        "std_err": (
            "[09:30:19 UTC] ERROR [worldpay_emaf_loader] Failed because of Invalid Data. Found Character where Numeric is expected at Record #1482 (Col 64-75: '00004250A99' in SETTLEMENT_AMT).\n"
            "[09:30:19 UTC] RECORD DETAIL: line=1482 store=24109 term=02 txn_ref=WP9928172 raw=\"DTL|24109|20261210|00004250A99|USD\"\n"
            "CAUAJM_E_10156 Job 711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000 terminated with exit code 65."
        ),
        "telemetry": {"cpu_pct": 29, "mem_pct": 46, "disk_tmp_pct": 31, "load_avg": "1.20, 1.10, 0.95"},
        "actions": [
            {
                "label": "Grep & Remove Invalid Record (#1482) and Continue Processing",
                "command": "grep -n '00004250A99' /data/momuat/inbound/WORLDPAY_EMAF_12102026093000.dat && grep -v '00004250A99' /data/momuat/inbound/WORLDPAY_EMAF_12102026093000.dat > /data/momuat/inbound/WORLDPAY_EMAF_12102026093000.clean && mv /data/momuat/inbound/WORLDPAY_EMAF_12102026093000.clean /data/momuat/inbound/WORLDPAY_EMAF_12102026093000.dat && sendevent -E FORCE_STARTJOB -J 711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000",
                "event_type": "REMEDIATION_SCRIPT",
                "risk": "low",
                "rationale": "Find out the record details (Record #1482, Store 24109 '00004250A99'), grep the file to remove the corrupt record, and continue processing (SIM01 verified runtime: 1m 37s, exit 0).",
            },
            {
                "label": "Force Start 711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000",
                "command": "sendevent -E FORCE_STARTJOB -J 711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000",
                "event_type": "FORCE_STARTJOB",
                "risk": "low",
                "rationale": "Restarts WorldPay EMAF settlement loader on the sanitized file.",
            },
        ],
    },
    "job_711_worldpay_sim01": {
        "exit_code": 65,
        "signal": None,
        "severity": "high",
        "title": "711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000_SIM01: Failed because of Invalid Data. Found Character where Numeric is expected",
        "error": "Failed because of Invalid Data. Found Character where Numeric is expected",
        "root_cause": (
            "Failed because of Invalid Data. Found Character where Numeric is expected at Record #1482 (Store #24109).\n\n"
            "**Mitigation:** Find out the record details, grep the file and remove the record and continue processing (SIM01 verified: Status SUCCESS, Exit Code 0, Runtime 1m 37s)."
        ),
        "suggested_action": "Find out the record details, grep the file and remove the record and continue processing.",
        "std_out": (
            "[09:30:01 UTC] CAUAJM_I_40245 EVENT: CHANGE_STATUS STATUS: RUNNING JOB: 711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000_SIM01 MACHINE: sei-momuat-sim-01.7-11.com\n"
            "[09:30:02 UTC] Parsing WorldPay EMAF batch file /data/momuat/inbound/WORLDPAY_EMAF_12102026093000_SIM01.dat"
        ),
        "std_err": (
            "[09:30:19 UTC] ERROR [worldpay_emaf_loader] Failed because of Invalid Data. Found Character where Numeric is expected at Record #1482.\n"
            "CAUAJM_E_10156 Job 711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000_SIM01 terminated with exit code 65."
        ),
        "telemetry": {"cpu_pct": 29, "mem_pct": 46, "disk_tmp_pct": 31, "load_avg": "1.20, 1.10, 0.95"},
        "actions": [
            {
                "label": "Grep & Remove Invalid Record (#1482) in SIM01 and Continue Processing",
                "command": "grep -v '00004250A99' /data/momuat/inbound/WORLDPAY_EMAF_12102026093000_SIM01.dat > /data/momuat/inbound/WORLDPAY_EMAF_12102026093000_SIM01.clean && mv /data/momuat/inbound/WORLDPAY_EMAF_12102026093000_SIM01.clean /data/momuat/inbound/WORLDPAY_EMAF_12102026093000_SIM01.dat && sendevent -E FORCE_STARTJOB -J 711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000_SIM01",
                "event_type": "REMEDIATION_SCRIPT",
                "risk": "low",
                "rationale": "Removes corrupt record via grep and completes SIM01 in 1m 37s with Exit Code 0.",
            },
        ],
    },
    "job_711_box": {
        "exit_code": 1,
        "signal": None,
        "severity": "high",
        "title": "711_MOMUAT_FIN_SETTLEMENT_BOX entered FAILURE state due to child job abort (exit 1)",
        "error": "CAUAJM_E_50198 Box 711_MOMUAT_FIN_SETTLEMENT_BOX terminated in FAILURE state due to child job failure",
        "root_cause": (
            "Parent container box 711_MOMUAT_FIN_SETTLEMENT_BOX transitioned to FA because one or more child settlement jobs "
            "(711_MOMUAT_MOM-I-007_CASH_CMD, 711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD, or 711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000) "
            "failed during the daily MOMUAT financial settlement window."
        ),
        "suggested_action": "Remediate the failed child job inside 711_MOMUAT_FIN_SETTLEMENT_BOX and force-start the child pipeline",
        "std_out": (
            "[05:00:00 UTC] CAUAJM_I_40245 EVENT: CHANGE_STATUS STATUS: RUNNING JOB: 711_MOMUAT_FIN_SETTLEMENT_BOX\n"
            "[05:15:40 UTC] Child job inside 711_MOMUAT_FIN_SETTLEMENT_BOX reported status FAILURE"
        ),
        "std_err": (
            "CAUAJM_E_50198 Box job 711_MOMUAT_FIN_SETTLEMENT_BOX failed because a child job failed.\n"
            "CAUAJM_I_40245 EVENT: ALARM ALARM: JOBFAILURE JOB: 711_MOMUAT_FIN_SETTLEMENT_BOX"
        ),
        "telemetry": {"cpu_pct": 14, "mem_pct": 28, "disk_tmp_pct": 19, "load_avg": "0.55, 0.48, 0.40"},
        "actions": [
            {
                "label": "Force Start Child 711_MOMUAT_MOM-I-007_CASH_CMD",
                "command": "sendevent -E FORCE_STARTJOB -J 711_MOMUAT_MOM-I-007_CASH_CMD",
                "event_type": "FORCE_STARTJOB",
                "risk": "low",
                "rationale": "Restarts the upstream MOM-I-007 cash job inside 711_MOMUAT_FIN_SETTLEMENT_BOX.",
            },
            {
                "label": "Reset Box 711_MOMUAT_FIN_SETTLEMENT_BOX Status to SU",
                "command": "sendevent -E CHANGE_STATUS -s SU -J 711_MOMUAT_FIN_SETTLEMENT_BOX",
                "event_type": "CHANGE_STATUS_SU",
                "risk": "medium",
                "rationale": "Marks parent box status SU once all child settlement jobs complete.",
            },
        ],
    },
    "job_store_credit": {
        "exit_code": 42,
        "signal": None,
        "severity": "high",
        "title": "711_MOMUAT_STORE_CREDIT_CHATBOT_CMD detected 36 uncalculated store credits ($222.00 variance) across active sales & deals (exit 42)",
        "error": "STORE_CREDIT_RULE_BREACH: 36 of 73 sales ($222.00) missing from dbo.DealStoreCredit after usp_LoadStoreCredit — including 13 active-sale/open-store anomalies ($71.50) (exit 42)",
        "root_cause": (
            "Store Credit Monitoring Agent audited 73 POS sales against 64 deals in RetailDWH and found 36 uncalculated store credits ($222.00): "
            "(1) 5 active-sale + active-deal rows (SaleID 65, 68, 69, 71, 72; $15.00) arrived after the 10/26/2026 batch and cannot be "
            "re-run without adding a NOT EXISTS idempotency guard to usp_LoadStoreCredit; (2) SaleID 66 (CaseID 53, Store 10022; $2.00) "
            "breached the $50.00 MaxAmountMonthly cap consumed by SaleID 53, compounded by usp_LoadStoreCredit comparing MONTH(sc.CreatedDate) "
            "against MONTH(gs.TransactionDate); (3) Stores 10007, 10014, and 10026 have Store_Status='Open' (capital O), causing 5 active-deal "
            "sales (SaleID 3, 38, 45, 57, 70; $41.00) to fail strict `st.Store_Status = 'open'`; and (4) Deals 5–8 have malformed DD/MM/YYYY "
            "or inverted DealStartDate values ('31/3/2026'..'31/3/2029')."
        ),
        "suggested_action": "Patch usp_LoadStoreCredit (LOWER(Store_Status), transaction month comparison, NOT EXISTS guard), normalize Store/Deals data, and backfill eligible credits",
        "std_out": (
            "[11:00:01 UTC] CAUAJM_I_40245 EVENT: CHANGE_STATUS STATUS: RUNNING JOB: 711_MOMUAT_STORE_CREDIT_CHATBOT_CMD MACHINE: sei-retail-dwh-01.7-11.com\n"
            "[11:00:03 UTC] Loaded RetailDWH tables: Store (32), ItemMaster (32), ItemLocation (64), Deals (64), Sales (73), DealStoreCredit (37)\n"
            "[11:00:05 UTC] Evaluating Store Credit Validation Rules (BR-01..BR-05) against dbo.usp_LoadStoreCredit...\n"
            "[11:00:07 UTC] Credited Sales: 37 ($274.50) | Uncalculated Sales: 36 ($222.00) | Active-Sale + Open-Store Discrepancies: 13 ($71.50)"
        ),
        "std_err": (
            "[11:00:08 UTC] ERROR [store_credit_rag_agent] BR-05: 5 eligible active sales (SaleID 65, 68, 69, 71, 72) missing from dbo.DealStoreCredit.\n"
            "[11:00:08 UTC] ERROR [store_credit_rag_agent] BR-03: SaleID 66 (CaseID 53, Store 10022) blocked by MaxAmountMonthly=$50.00 cap ($50+$2=$52) & MONTH(sc.CreatedDate) mismatch.\n"
            "[11:00:08 UTC] ERROR [store_credit_rag_agent] BR-01/BR-02: 7 sales blocked by Store_Status='Open' casing (Stores 10007, 10014, 10026) and 4 deals (CaseID 5-8) have DD/MM/YYYY dates.\n"
            "CAUAJM_E_10156 Job 711_MOMUAT_STORE_CREDIT_CHATBOT_CMD terminated with exit code 42."
        ),
        "telemetry": {"cpu_pct": 48, "mem_pct": 62, "disk_tmp_pct": 35, "load_avg": "2.40, 2.15, 1.90"},
        "actions": [
            {
                "label": "Normalize Store_Status ('Open' -> 'open') & Fix DD/MM/YYYY Deal Dates",
                "command": "sqlcmd -S sei-retail-dwh.7-11.com -d RetailDWH -Q \"UPDATE dbo.Store SET Store_Status='open' WHERE Store_Status='Open'; UPDATE dbo.Deals SET DealStartDate='1/1/2026', DealEndDate='12/31/2026' WHERE CaseID IN (5,6,7,8);\"",
                "event_type": "REMEDIATION_SCRIPT",
                "risk": "low",
                "rationale": "Resolves BR-01 case-sensitivity mismatch on Stores 10007, 10014, 10026 and repairs BR-02 DD/MM/YYYY & inverted deal dates on CaseID 5–8.",
            },
            {
                "label": "Patch usp_LoadStoreCredit & Backfill Missing Store Credits",
                "command": "sendevent -E FORCE_STARTJOB -J 711_MOMUAT_STORE_CREDIT_CHATBOT_CMD",
                "event_type": "FORCE_STARTJOB",
                "risk": "low",
                "rationale": "Applies idempotent NOT EXISTS guard and transaction-month cap check in usp_LoadStoreCredit, then calculates missing store credits.",
            },
            {
                "label": "Hold Downstream MOMUAT Financial Settlement Box",
                "command": "sendevent -E JOB_ON_HOLD -J 711_MOMUAT_FIN_SETTLEMENT_BOX",
                "event_type": "JOB_ON_HOLD",
                "risk": "low",
                "rationale": "Holds downstream GL settlement ingestion until missing store credits ($222.00) are reconciled.",
            },
        ],
    },
}

runs: list[dict[str, Any]] = []
findings: list[dict[str, Any]] = []
last_sweep_at: datetime = _now()


def _flow(flow_id: str) -> dict[str, Any] | None:
    return next((f for f in FLOWS if f["id"] == flow_id), None)


def _flow_by_name(name: str) -> dict[str, Any] | None:
    return next((f for f in FLOWS if f["name"] == name), None)


def get_failure_scenario(flow_id: str) -> dict[str, Any]:
    return JOB_FAILURE_CATALOG.get(flow_id, JOB_FAILURE_CATALOG["job_711_cash"])


def _format_runtime(duration_ms: int) -> str:
    total_s = max(1, round(duration_ms / 1000))
    m, s = divmod(total_s, 60)
    return f"{m}m {s}s" if m else f"{s}s"


def _success_stdout(flow: dict[str, Any], started: datetime, finished: datetime | None) -> str:
    ts1 = started.strftime("%H:%M:%S UTC")
    ts2 = (finished or _now()).strftime("%H:%M:%S UTC")
    dur_ms = flow.get("default_duration_ms") or (
        int(((finished or _now()) - started).total_seconds() * 1000)
    )
    rt_str = _format_runtime(dur_ms)
    return (
        f"[{ts1}] CAUAJM_I_40245 EVENT: CHANGE_STATUS STATUS: RUNNING JOB: {flow['name']} MACHINE: {flow['machine']}\n"
        f"[{ts1}] Sourcing environment profile {flow['profile']} as {flow['owner']}\n"
        f"[{ts1}] Executing: {flow['command']}\n"
        f"[{ts2}] CAUAJM_I_40245 EVENT: CHANGE_STATUS STATUS: SUCCESS JOB: {flow['name']} EXITCODE: 0 RUNTIME: {rt_str}"
    )


def _build_steps(status: str, exit_code: int | None) -> list[dict[str, Any]]:
    if status == "succeeded":
        return [
            {"name": s, "status": "succeeded", "autosys_status": "SU", "exit_code": 0}
            for s in STEPS
        ]
    if status == "failed":
        failed_idx = 3  # command-exec
        out = []
        for i, s in enumerate(STEPS):
            if i < failed_idx:
                out.append({"name": s, "status": "succeeded", "autosys_status": "SU", "exit_code": 0})
            elif i == failed_idx:
                out.append({"name": s, "status": "failed", "autosys_status": "FA", "exit_code": exit_code or 1})
            else:
                out.append({"name": s, "status": "skipped", "autosys_status": "IN", "exit_code": None})
        return out
    if status == "terminated":
        out = []
        for i, s in enumerate(STEPS):
            if i < 3:
                out.append({"name": s, "status": "succeeded", "autosys_status": "SU", "exit_code": 0})
            elif i == 3:
                out.append({"name": s, "status": "terminated", "autosys_status": "TE", "exit_code": exit_code or 143})
            else:
                out.append({"name": s, "status": "skipped", "autosys_status": "IN", "exit_code": None})
        return out
    # running or queued
    out = []
    for i, s in enumerate(STEPS):
        if i < 3:
            out.append({"name": s, "status": "succeeded", "autosys_status": "SU", "exit_code": 0})
        elif i == 3:
            out.append({"name": s, "status": "running", "autosys_status": "RU", "exit_code": None})
        else:
            out.append({"name": s, "status": "pending", "autosys_status": "IN", "exit_code": None})
    return out


def _new_run(
    flow_id: str,
    started: datetime,
    status: str,
    trigger: str,
    finished: datetime | None = None,
    ntry: int = 1,
    agent_triggered: bool = False,
    finding_id: str | None = None,
    duration_ms: int | None = None,
) -> dict[str, Any]:
    flow = _flow(flow_id) or FLOWS[0]
    scenario = get_failure_scenario(flow_id)
    if status == "succeeded":
        autosys_status = "SU"
        exit_code: int | None = 0
        error: str | None = None
        std_out = _success_stdout(flow, started, finished)
        std_err = ""
    elif status == "failed":
        autosys_status = "FA"
        exit_code = scenario["exit_code"]
        error = scenario["error"]
        std_out = scenario["std_out"]
        std_err = scenario["std_err"]
    elif status == "terminated":
        autosys_status = "TE"
        exit_code = 143
        error = f"CAUAJM_E_10157 Job {flow['name']} killed via sendevent KILLJOB (SIGTERM 143)"
        std_out = _success_stdout(flow, started, finished).splitlines()[0]
        std_err = error
    else:
        autosys_status = "RU"
        exit_code = None
        error = None
        ts = started.strftime("%H:%M:%S UTC")
        std_out = (
            f"[{ts}] CAUAJM_I_40245 EVENT: CHANGE_STATUS STATUS: RUNNING JOB: {flow['name']} MACHINE: {flow['machine']}\n"
            f"[{ts}] Sourcing profile {flow['profile']} and streaming stdout to {flow['std_out_file']}..."
        )
        std_err = ""

    computed_duration_ms = (
        duration_ms
        if duration_ms is not None
        else (
            flow.get("default_duration_ms")
            if status == "succeeded" and flow.get("default_duration_ms")
            else int((finished - started).total_seconds() * 1000)
        )
        if finished
        else None
    )

    return {
        "id": f"run_{_id()}",
        "run_num": _next_run_num(),
        "ntry": ntry,
        "flow_id": flow_id,
        "flow_name": flow["name"],
        "box_name": flow["box_name"],
        "job_type": flow["job_type"],
        "machine": flow["machine"],
        "owner": flow["owner"],
        "command": flow["command"],
        "condition": flow["condition"],
        "status": status,
        "autosys_status": autosys_status,
        "exit_code": exit_code,
        "trigger": trigger,
        "started_at": started.isoformat(),
        "finished_at": finished.isoformat() if finished else None,
        "duration_ms": computed_duration_ms,
        "error": error,
        "std_out": std_out,
        "std_err": std_err,
        "agent_triggered": agent_triggered,
        "finding_id": finding_id,
        "steps": _build_steps(status, exit_code),
    }


def build_evidence(run: dict[str, Any], flow: dict[str, Any]) -> dict[str, Any]:
    scenario = get_failure_scenario(flow["id"])
    upstream: list[dict[str, Any]] = []
    if flow.get("condition"):
        # Parse s(JOB_NAME)
        cond = flow["condition"]
        if "(" in cond and ")" in cond:
            up_name = cond.split("(", 1)[1].split(")", 1)[0]
            up_flow = _flow_by_name(up_name)
            if up_flow:
                upstream.append({
                    "job_name": up_flow["name"],
                    "status": up_flow["autosys_status"],
                    "last_run": "completed prior to condition evaluation",
                })
    if flow.get("box_name"):
        box_flow = _flow_by_name(flow["box_name"])
        if box_flow:
            upstream.append({
                "job_name": box_flow["name"],
                "status": box_flow["autosys_status"],
                "last_run": "parent box container",
            })

    downstream: list[dict[str, Any]] = []
    for candidate in FLOWS:
        cond = candidate.get("condition") or ""
        if flow["name"] in cond:
            downstream.append({
                "job_name": candidate["name"],
                "status": candidate["autosys_status"],
                "reason": f"Blocked on starting condition {cond}",
            })
        elif flow["job_type"] == "BOX" and candidate.get("box_name") == flow["name"]:
            downstream.append({
                "job_name": candidate["name"],
                "status": candidate["autosys_status"],
                "reason": f"Member of parent box {flow['name']}",
            })

    matched_skill, matched_triggers = skills.match_skill_for_incident(
        flow=flow,
        run=run,
        error_text=run.get("error") or scenario["error"],
        std_err=run.get("std_err") or scenario["std_err"],
        exit_code=run["exit_code"] if run["exit_code"] is not None else scenario["exit_code"],
        job_type=flow.get("job_type"),
    )

    investigation_steps = [
        f"Activated Scenario Skill `{matched_skill['name']}` (`{matched_skill['id']}` · {matched_skill['category']}) matched on [{', '.join(matched_triggers)}].",
        f"Triaged incident on `{flow['name']}` (run #{run['run_num']}) — confirmed status FA with exit_code={run['exit_code']}.",
        f"Inspected runtime definition and verified precondition `{flow.get('condition') or 'none'}` and SLA window={flow['max_run_alarm']}m.",
        f"Correlated stderr/stdout log tails from `{flow['machine']}:{flow['std_err_file']}` and `{flow['std_out_file']}`.",
        f"Assessed dependency blast radius: {len(upstream)} upstream precondition(s) and {len(downstream)} downstream dependent service(s) impacted.",
        f"Sampled host telemetry on `{flow['machine']}` (CPU {scenario['telemetry']['cpu_pct']}%, Mem {scenario['telemetry']['mem_pct']}%, /tmp {scenario['telemetry']['disk_tmp_pct']}%) and synthesized skill runbook actions.",
    ]

    return {
        "exit_code": run["exit_code"] if run["exit_code"] is not None else scenario["exit_code"],
        "signal": scenario.get("signal"),
        "machine": flow["machine"],
        "owner": flow["owner"],
        "command": flow["command"],
        "condition": flow["condition"],
        "std_out_file": flow["std_out_file"],
        "std_err_file": flow["std_err_file"],
        "std_out_tail": run.get("std_out") or scenario["std_out"],
        "std_err_tail": run.get("std_err") or scenario["std_err"],
        "jil_definition": flow["jil"],
        "upstream_dependencies": upstream,
        "downstream_impacts": downstream,
        "machine_telemetry": dict(scenario["telemetry"]),
        "investigation_steps": investigation_steps,
        "skill_id": matched_skill["id"],
        "skill_name": matched_skill["name"],
        "skill_category": matched_skill["category"],
        "matched_triggers": matched_triggers,
        "skill_playbook": list(matched_skill.get("diagnostic_playbook", [])),
    }


def _create_finding_from_diagnosis(
    run: dict[str, Any],
    flow: dict[str, Any],
    evidence: dict[str, Any],
    diagnosis: dict[str, Any],
    created_at: datetime | None = None,
    status: str = "open",
) -> dict[str, Any]:
    scenario = get_failure_scenario(flow["id"])
    proposed_actions = [
        {
            "id": f"act_{_id()}",
            "label": act["label"],
            "command": act["command"],
            "event_type": act["event_type"],
            "risk": act["risk"],
            "rationale": act["rationale"],
            "status": "pending",
            "executed_at": None,
            "execution_output": None,
        }
        for act in scenario["actions"]
    ]
    finding = {
        "id": f"fd_{_id()}",
        "run_id": run["id"],
        "run_num": run["run_num"],
        "flow_id": flow["id"],
        "flow_name": flow["name"],
        "box_name": flow["box_name"],
        "machine": flow["machine"],
        "exit_code": evidence["exit_code"],
        "severity": diagnosis.get("severity", scenario["severity"]),
        "title": diagnosis.get("title", scenario["title"]),
        "detail": diagnosis.get("detail", scenario["error"]),
        "root_cause": diagnosis.get("root_cause", scenario["root_cause"]),
        "suggested_action": diagnosis.get("suggested_action", scenario["suggested_action"]),
        "status": status,
        "created_at": (created_at or _now()).isoformat(),
        "model": diagnosis.get("model", config.DEFAULT_MODEL),
        "provider": diagnosis.get("provider", f"7ai-platform ({config.DEFAULT_MODEL})"),
        "skill_id": diagnosis.get("skill_id") or evidence.get("skill_id") or "generic-it-incident-triage",
        "skill_name": diagnosis.get("skill_name") or evidence.get("skill_name") or "Generic IT On-Call Incident Triage",
        "skill_category": diagnosis.get("skill_category") or evidence.get("skill_category") or "General IT Operations / SRE",
        "matched_triggers": diagnosis.get("matched_triggers") or evidence.get("matched_triggers") or [],
        "evidence": evidence,
        "proposed_actions": proposed_actions,
    }
    run["agent_triggered"] = True
    run["finding_id"] = finding["id"]
    findings.insert(0, finding)
    return finding


def seed() -> None:
    """Populate realistic 24h AutoSys run history with ZERO failures on startup and live running jobs."""
    if runs:
        return
    now = _now()

    # 1. Historical succeeded runs over the past 24h across jobs (no failures)
    for flow in FLOWS:
        default_ms = flow.get("default_duration_ms", 134000)
        count = 4 if flow["job_type"] != "BOX" else 3
        for idx in range(count):
            mins_ago = (idx + 1) * 180 + _rng.randint(10, 45)
            start = now - timedelta(minutes=mins_ago)
            dur = timedelta(milliseconds=default_ms)
            run = _new_run(
                flow["id"],
                start,
                "succeeded",
                flow["trigger"],
                start + dur,
                duration_ms=default_ms,
            )
            runs.append(run)

    # 2. Recent SIM01 verified benchmark & healthy runs (5 AutoSys + 1 Store Credit = 6 healthy in top 9)
    sim01_specs = [
        ("job_711_box", 3, 58000),
        ("job_711_worldpay_sim01", 2, 97000),      # 1m 37s
        ("job_store_credit", 1, 56000),            # 56.0s (Store Credit healthy)
        ("job_711_superfleet_sim01", 1, 342000),   # 5m 42s
        ("job_711_cash_sim01", 1, 134000),         # 2m 14s
        ("job_711_cash", 1, 40000),                # 40.0s
    ]
    for flow_id, mins_ago, dur_ms in sim01_specs:
        flow = _flow(flow_id)
        if not flow:
            continue
        flow["autosys_status"] = "SU"
        flow["last_exit_code"] = 0
        finish_t = now - timedelta(minutes=mins_ago)
        start_t = finish_t - timedelta(milliseconds=dur_ms)
        sim_run = _new_run(
            flow_id,
            start_t,
            "succeeded",
            flow["trigger"],
            finish_t,
            duration_ms=dur_ms,
        )
        runs.append(sim_run)

    # 3. Live running jobs (3 AutoSys running jobs at the top of the 9-record queue)
    live_specs = [
        ("job_711_worldpay", 33, 3600),
        ("job_711_superfleet", 17, 3600),
        ("job_711_cash", 1, 3600),
    ]
    for flow_id, secs_ago, planned_s in live_specs:
        flow = _flow(flow_id)
        if not flow:
            continue
        flow["autosys_status"] = "RU"
        live = _new_run(flow_id, now - timedelta(seconds=secs_ago), "running", flow["trigger"])
        live["planned_s"] = planned_s
        live["force_succeed"] = True
        runs.append(live)

    runs.sort(key=lambda r: r["started_at"], reverse=True)
    findings.sort(key=lambda f: f["created_at"], reverse=True)


def list_flows() -> list[dict[str, Any]]:
    out = []
    for f in FLOWS:
        fr = [r for r in runs if r["flow_id"] == f["id"]]
        fr_sorted = sorted(fr, key=lambda r: r["started_at"], reverse=True)
        done = [r for r in fr if r["status"] in ("succeeded", "failed", "terminated")]
        ok = [r for r in done if r["status"] == "succeeded"]
        latest_run = fr_sorted[0] if fr_sorted else None
        uninv = len([r for r in fr if r["status"] == "failed" and not r.get("agent_triggered", False)])
        open_fd = len([x for x in findings if x["flow_id"] == f["id"] and x["status"] == "open"])
        out.append({
            **f,
            "last_exit_code": latest_run["exit_code"] if latest_run and latest_run["exit_code"] is not None else f.get("last_exit_code"),
            "runs_total": len(fr),
            "success_rate": round(len(ok) / len(done) * 100, 1) if done else None,
            "last_run_at": latest_run["started_at"] if latest_run else None,
            "last_run_id": latest_run["id"] if latest_run else None,
            "uninvestigated_failures": uninv,
            "open_findings": open_fd,
        })
    return out


def list_runs(
    status: str | None = None,
    flow_id: str | None = None,
    limit: int = 100,
) -> list[dict[str, Any]]:
    res = runs
    if status:
        res = [r for r in res if r["status"] == status]
    if flow_id:
        res = [r for r in res if r["flow_id"] == flow_id]
    return sorted(res, key=lambda r: r["started_at"], reverse=True)[:limit]


def get_run(run_id: str) -> dict[str, Any] | None:
    return next((r for r in runs if r["id"] == run_id), None)


def trigger_run(flow_id: str, trigger: str = "sendevent:FORCE_STARTJOB", ntry: int = 1) -> dict[str, Any] | None:
    flow = _flow(flow_id)
    if not flow:
        return None
    flow["status"] = "active"
    flow["autosys_status"] = "RU"
    run = _new_run(flow_id, _now(), "running", trigger, ntry=ntry)
    run["planned_s"] = _rng.randint(35, 50)
    run["force_succeed"] = True
    runs.insert(0, run)
    return run


def _apply_failure_to_run(run: dict[str, Any]) -> dict[str, Any]:
    """Transition an existing run into FA state and update its flow/box status."""
    now = _now()
    started = datetime.fromisoformat(run["started_at"])
    flow = _flow(run["flow_id"])
    scenario = get_failure_scenario(run["flow_id"])
    run["status"] = "failed"
    run["autosys_status"] = "FA"
    run["exit_code"] = scenario["exit_code"]
    run["error"] = scenario["error"]
    run["std_out"] = scenario["std_out"]
    run["std_err"] = scenario["std_err"]
    run["finished_at"] = now.isoformat()
    run["duration_ms"] = max(1000, int((now - started).total_seconds() * 1000))
    run["steps"] = _build_steps("failed", scenario["exit_code"])
    if flow:
        flow["autosys_status"] = "FA"
        flow["last_exit_code"] = scenario["exit_code"]
        if flow.get("box_name"):
            box = _flow_by_name(flow["box_name"])
            if box:
                box["autosys_status"] = "FA"
                box["last_exit_code"] = 1
    return run


async def fail_run(
    run_id: str,
    model: str | None = None,
    skill_id: str | None = None,
) -> dict[str, Any] | None:
    """Fail a running job run and automatically invoke the AI incident response agent."""
    run = get_run(run_id)
    if not run:
        return None
    _apply_failure_to_run(run)
    finding = await trigger_agent_for_run(run["id"], model=model, skill_id=skill_id)
    return {
        **run,
        "finding": finding,
    }


async def fail_flow(
    flow_id: str,
    model: str | None = None,
    skill_id: str | None = None,
) -> dict[str, Any] | None:
    """Fail the active running run of a flow (or start and fail one) and auto-invoke the AI agent."""
    flow = _flow(flow_id)
    if not flow:
        return None
    running_run = next(
        (r for r in runs if r["flow_id"] == flow_id and r["status"] == "running"),
        None,
    )
    if not running_run:
        now = _now()
        started = now - timedelta(seconds=_rng.randint(8, 22))
        running_run = _new_run(
            flow_id,
            started,
            "running",
            "operator_fault_injection",
            ntry=1,
        )
        runs.insert(0, running_run)
    return await fail_run(running_run["id"], model=model, skill_id=skill_id)


def send_event(flow_id: str, event: str) -> dict[str, Any] | None:
    """Execute an AutoSys sendevent command against a job/flow."""
    flow = _flow(flow_id)
    if not flow:
        return None

    created_run: dict[str, Any] | None = None
    job_name = flow["name"]

    if event == "FORCE_STARTJOB":
        created_run = trigger_run(flow_id, trigger="sendevent:FORCE_STARTJOB", ntry=2)
        msg = (
            f"CAUAJM_I_40245 EVENT: FORCE_STARTJOB JOB: {job_name}\n"
            f"CAUAJM_I_10082 [{flow['machine']} connected for {job_name} run_num={created_run['run_num'] if created_run else ''}]"
        )
    elif event == "JOB_ON_HOLD":
        flow["status"] = "on_hold"
        flow["autosys_status"] = "OH"
        msg = f"CAUAJM_I_40245 EVENT: JOB_ON_HOLD JOB: {job_name} -> STATUS: ON_HOLD (OH)"
    elif event == "JOB_OFF_HOLD":
        flow["status"] = "active"
        flow["autosys_status"] = "IN"
        msg = f"CAUAJM_I_40245 EVENT: JOB_OFF_HOLD JOB: {job_name} -> STATUS: INACTIVE (IN)"
    elif event == "JOB_ON_ICE":
        flow["status"] = "on_ice"
        flow["autosys_status"] = "OI"
        msg = f"CAUAJM_I_40245 EVENT: JOB_ON_ICE JOB: {job_name} -> STATUS: ON_ICE (OI)"
    elif event == "JOB_OFF_ICE":
        flow["status"] = "active"
        flow["autosys_status"] = "IN"
        msg = f"CAUAJM_I_40245 EVENT: JOB_OFF_ICE JOB: {job_name} -> STATUS: INACTIVE (IN)"
    elif event == "KILLJOB":
        flow["autosys_status"] = "TE"
        flow["last_exit_code"] = 143
        for r in runs:
            if r["flow_id"] == flow_id and r["status"] == "running":
                now = _now()
                r["status"] = "terminated"
                r["autosys_status"] = "TE"
                r["exit_code"] = 143
                r["finished_at"] = now.isoformat()
                r["duration_ms"] = int((now - datetime.fromisoformat(r["started_at"])).total_seconds() * 1000)
                r["error"] = f"CAUAJM_E_10157 Job {job_name} terminated via sendevent -E KILLJOB (SIGTERM)"
                r["steps"] = _build_steps("terminated", 143)
                created_run = r
                break
        msg = f"CAUAJM_I_40245 EVENT: KILLJOB JOB: {job_name} -> STATUS: TERMINATED (TE)"
    elif event == "CHANGE_STATUS_SU":
        flow["status"] = "active"
        flow["autosys_status"] = "SU"
        flow["last_exit_code"] = 0
        # Also mark latest failed run as SU if applicable
        latest_failed = next((r for r in runs if r["flow_id"] == flow_id and r["status"] == "failed"), None)
        if latest_failed:
            latest_failed["status"] = "succeeded"
            latest_failed["autosys_status"] = "SU"
            latest_failed["exit_code"] = 0
            latest_failed["steps"] = _build_steps("succeeded", 0)
            created_run = latest_failed
        msg = f"CAUAJM_I_40245 EVENT: CHANGE_STATUS STATUS: SUCCESS (SU) JOB: {job_name}"
    elif event == "CHANGE_STATUS_IN":
        flow["status"] = "active"
        flow["autosys_status"] = "IN"
        msg = f"CAUAJM_I_40245 EVENT: CHANGE_STATUS STATUS: INACTIVE (IN) JOB: {job_name}"
    else:
        msg = f"CAUAJM_I_40245 EVENT: {event} JOB: {job_name}"

    enriched_flow = next((x for x in list_flows() if x["id"] == flow_id), flow)
    return {
        "flow": enriched_flow,
        "run": created_run,
        "message": msg,
    }


async def trigger_agent_for_run(
    run_id: str,
    model: str | None = None,
    skill_id: str | None = None,
) -> dict[str, Any] | None:
    """Manually trigger the AI incident response agent for a specific failed run."""
    from . import chat

    run = get_run(run_id)
    if not run:
        return None
    if run.get("finding_id") and not model and not skill_id:
        existing = next((f for f in findings if f["id"] == run["finding_id"]), None)
        if existing:
            return existing

    flow = _flow(run["flow_id"])
    if not flow:
        return None

    evidence = build_evidence(run, flow)
    diagnosis = await chat.investigate_failure(run, flow, evidence, model=model, skill_id=skill_id)
    if run.get("finding_id"):
        existing = next((f for f in findings if f["id"] == run["finding_id"]), None)
        if existing:
            existing["root_cause"] = diagnosis.get("root_cause", existing["root_cause"])
            existing["model"] = diagnosis.get("model", config.DEFAULT_MODEL)
            existing["provider"] = diagnosis.get("provider", existing["provider"])
            existing["skill_id"] = diagnosis.get("skill_id", existing.get("skill_id"))
            existing["skill_name"] = diagnosis.get("skill_name", existing.get("skill_name"))
            existing["skill_category"] = diagnosis.get("skill_category", existing.get("skill_category"))
            existing["matched_triggers"] = diagnosis.get("matched_triggers", existing.get("matched_triggers"))
            return existing
    return _create_finding_from_diagnosis(run, flow, evidence, diagnosis)


async def trigger_agent_for_flow(
    flow_id: str,
    model: str | None = None,
    skill_id: str | None = None,
) -> dict[str, Any] | None:
    """Manually trigger the AI incident response agent for the latest failed run of a flow."""
    flow = _flow(flow_id)
    if not flow:
        return None
    flow_runs = sorted(
        [r for r in runs if r["flow_id"] == flow_id],
        key=lambda r: r["started_at"],
        reverse=True,
    )
    target_run = next(
        (r for r in flow_runs if r["status"] == "failed" and not r.get("agent_triggered", False)),
        None,
    )
    if not target_run:
        target_run = next((r for r in flow_runs if r["status"] == "failed"), None)
    if not target_run:
        failed = await fail_flow(flow_id, model=model, skill_id=skill_id)
        return failed.get("finding") if failed else None
    return await trigger_agent_for_run(target_run["id"], model=model, skill_id=skill_id)


def approve_finding_action(finding_id: str, action_id: str) -> dict[str, Any] | None:
    """Approve and execute a proposed remediation or sendevent action on a finding."""
    finding = next((f for f in findings if f["id"] == finding_id), None)
    if not finding:
        return None
    action = next((a for a in finding.get("proposed_actions", []) if a["id"] == action_id), None)
    if not action:
        return None

    now = _now()
    action["status"] = "executed"
    action["executed_at"] = now.isoformat()

    flow_id = finding["flow_id"]
    flow = _flow(flow_id)
    ev_type = action["event_type"]
    cmd = action["command"]

    # Determine target flow if command specifies -J <JOB_NAME>
    target_flow = flow
    if "-J " in cmd:
        after_j = cmd.split("-J ", 1)[1].strip().split()[0]
        by_name = _flow_by_name(after_j)
        if by_name:
            target_flow = by_name

    if ev_type in ("FORCE_STARTJOB", "REMEDIATION_SCRIPT"):
        # Create an immediate succeeded recovery run so the user sees instant recovery with SIM01 runtime
        t_flow = target_flow or flow
        if t_flow:
            dur_ms = t_flow.get("default_duration_ms", 134000)
            rec_start = now - timedelta(milliseconds=dur_ms)
            rec_run = _new_run(
                t_flow["id"],
                rec_start,
                "succeeded",
                f"agent:{ev_type}",
                finished=now,
                ntry=2,
                duration_ms=dur_ms,
            )
            runs.insert(0, rec_run)
            t_flow["status"] = "active"
            t_flow["autosys_status"] = "SU"
            t_flow["last_exit_code"] = 0
            # Check if parent box now has no failed child jobs
            if t_flow.get("box_name"):
                box = _flow_by_name(t_flow["box_name"])
                if box:
                    children = [c for c in FLOWS if c.get("box_name") == box["name"]]
                    if all(c["autosys_status"] != "FA" for c in children):
                        box["autosys_status"] = "SU"
                        box["last_exit_code"] = 0
            rt_str = _format_runtime(dur_ms)
            action["execution_output"] = (
                f"$ {cmd}\n"
                f"CAUAJM_I_40245 EVENT: FORCE_STARTJOB         JOB: {t_flow['name']}\n"
                f"CAUAJM_I_10082 [{t_flow['machine']} connected for {t_flow['name']} run_num={rec_run['run_num']} ntry=2]\n"
                f"CAUAJM_I_40245 EVENT: CHANGE_STATUS          STATUS: RUNNING         JOB: {t_flow['name']}\n"
                f"CAUAJM_I_40245 EVENT: CHANGE_STATUS          STATUS: SUCCESS         JOB: {t_flow['name']} EXITCODE: 0 RUNTIME: {rt_str}"
            )
    elif ev_type in ("JOB_ON_HOLD", "JOB_OFF_HOLD", "JOB_ON_ICE", "JOB_OFF_ICE", "KILLJOB", "CHANGE_STATUS_SU", "CHANGE_STATUS_IN"):
        t_flow = target_flow or flow
        if t_flow:
            res = send_event(t_flow["id"], ev_type)
            action["execution_output"] = f"$ {cmd}\n{res['message'] if res else 'Executed.'}"
    else:
        action["execution_output"] = f"$ {cmd}\nCAUAJM_I_40245 Command completed with exit status 0."

    return finding


def reject_finding_action(finding_id: str, action_id: str) -> dict[str, Any] | None:
    """Reject a proposed action on a finding."""
    finding = next((f for f in findings if f["id"] == finding_id), None)
    if not finding:
        return None
    action = next((a for a in finding.get("proposed_actions", []) if a["id"] == action_id), None)
    if not action:
        return None
    action["status"] = "rejected"
    action["executed_at"] = _now().isoformat()
    action["execution_output"] = "Operator rejected proposed action."
    return finding


def list_findings(status: str | None = None) -> list[dict[str, Any]]:
    if status:
        return [f for f in findings if f["status"] == status]
    return findings


def set_finding_status(finding_id: str, status: str) -> dict[str, Any] | None:
    f = next((x for x in findings if x["id"] == finding_id), None)
    if f:
        f["status"] = status
    return f


def record_store_credit_finding(dispatch_entry: dict[str, Any]) -> dict[str, Any]:
    """Create or update an incident finding when the Store Credit Agent dispatches research & next steps."""
    flow = _flow("job_store_credit") or FLOWS[-1]
    now = _now()
    run = _new_run(flow["id"], now - timedelta(seconds=12), "failed", "store_credit_validation_agent", finished=now)
    runs.insert(0, run)
    evidence = build_evidence(run, flow)
    diagnosis = {
        "severity": "high",
        "title": (
            f"Store Credit Validation Alert — Sale #{dispatch_entry['sale_id']} (Case #{dispatch_entry['case_id']}, "
            f"Store {dispatch_entry['store_id']} {dispatch_entry['store_name']}) missing ${dispatch_entry['expected_credit']:.2f} credit"
        ),
        "detail": dispatch_entry["research_summary"],
        "root_cause": (
            f"**Category:** {dispatch_entry['category']} ({', '.join(dispatch_entry['violated_rules'])})\n\n"
            f"**Agent Research:** {dispatch_entry['research_summary']}\n\n"
            f"**Next Steps Sent to {dispatch_entry['recipient']}:**\n"
            + "\n".join(f"- {step}" for step in dispatch_entry["next_steps"])
        ),
        "suggested_action": dispatch_entry["next_steps"][0] if dispatch_entry["next_steps"] else "Execute Store Credit remediation",
        "model": config.DEFAULT_MODEL,
        "provider": f"Store Credit Monitoring Agent ({config.DEFAULT_MODEL})",
        "skill_id": "store-credit-text-to-sql-rag",
        "skill_name": "Store Credit Monitoring Agent",
        "skill_category": "Retail DWH / GenAI Text-to-SQL",
        "matched_triggers": dispatch_entry["violated_rules"],
    }
    return _create_finding_from_diagnosis(run, flow, evidence, diagnosis, created_at=now)



def _pending_approvals_count() -> int:
    count = 0
    for f in findings:
        if f["status"] != "resolved":
            for a in f.get("proposed_actions", []):
                if a["status"] == "pending":
                    count += 1
    return count


def _uninvestigated_failures_count() -> int:
    return len([r for r in runs if r["status"] == "failed" and not r.get("agent_triggered", False)])


def stats() -> dict[str, Any]:
    cutoff = (_now() - timedelta(hours=24)).isoformat()
    recent = [r for r in runs if r["started_at"] >= cutoff]
    done = [r for r in recent if r["status"] in ("succeeded", "failed", "terminated")]
    failed = [r for r in done if r["status"] == "failed"]
    boxes = {f["box_name"] for f in FLOWS if f.get("box_name")} | {
        f["name"] for f in FLOWS if f["job_type"] == "BOX"
    }
    return {
        "active_flows": len([f for f in FLOWS if f["status"] == "active"]),
        "paused_flows": len([f for f in FLOWS if f["status"] != "active"]),
        "total_boxes": len(boxes),
        "on_hold_or_ice": len([
            f for f in FLOWS
            if f["status"] in ("on_hold", "on_ice") or f["autosys_status"] in ("OH", "OI")
        ]),
        "runs_24h": len(recent),
        "failures_24h": len(failed),
        "uninvestigated_failures": _uninvestigated_failures_count(),
        "running_now": len([r for r in runs if r["status"] == "running"]),
        "success_rate_24h": round((len(done) - len(failed)) / len(done) * 100, 1) if done else None,
        "open_findings": len([f for f in findings if f["status"] == "open"]),
        "pending_approvals": _pending_approvals_count(),
    }


def agent_status() -> dict[str, Any]:
    return {
        "mode": "auto-on-failure",
        "agent_profile": "generic-it-incident-response",
        "skills_loaded": len(skills.list_skills()),
        "auto_trigger": True,
        "watching_flows": len([f for f in FLOWS if f["status"] == "active"]),
        "uninvestigated_failures": _uninvestigated_failures_count(),
        "open_findings": len([f for f in findings if f["status"] == "open"]),
        "pending_approvals": _pending_approvals_count(),
        "last_sweep_at": last_sweep_at.isoformat(),
        "sweep_interval_s": config.SWEEP_INTERVAL_S,
    }


def _finish_run(run: dict[str, Any]) -> None:
    """Finish a running job as SU. Jobs never fail automatically in the background."""
    now = _now()
    started = datetime.fromisoformat(run["started_at"])
    flow = _flow(run["flow_id"])
    run["finished_at"] = now.isoformat()
    run["duration_ms"] = (
        flow.get("default_duration_ms")
        if flow and flow.get("default_duration_ms")
        else int((now - started).total_seconds() * 1000)
    )

    run["status"] = "succeeded"
    run["autosys_status"] = "SU"
    run["exit_code"] = 0
    run["error"] = None
    if flow:
        run["std_out"] = _success_stdout(flow, started, now)
        flow["autosys_status"] = "SU"
        flow["last_exit_code"] = 0
    run["std_err"] = ""
    run["steps"] = _build_steps("succeeded", 0)


async def watcher() -> None:
    """Advance live runs (always succeeding unless failed by user) and keep scheduled jobs running."""
    global last_sweep_at
    ticks = 0
    while True:
        await asyncio.sleep(config.SWEEP_INTERVAL_S)
        ticks += 1
        last_sweep_at = _now()
        for run in [r for r in runs if r["status"] == "running"]:
            started = datetime.fromisoformat(run["started_at"])
            if (_now() - started).total_seconds() >= run.get("planned_s", 3600):
                _finish_run(run)
        running_count = len([r for r in runs if r["status"] == "running"])
        if running_count < 2 or ticks % 4 == 0:
            scheduled = [
                f for f in FLOWS
                if f["status"] == "active"
                and f["autosys_status"] not in ("OH", "OI", "FA", "RU")
                and f["job_type"] != "BOX"
                and not f["id"].endswith("_sim01")
            ]
            if scheduled:
                flow = _rng.choice(scheduled)
                flow["autosys_status"] = "RU"
                run = _new_run(flow["id"], _now(), "running", "schedule")
                run["planned_s"] = 3600
                run["force_succeed"] = True
                runs.insert(0, run)
        del runs[400:]
