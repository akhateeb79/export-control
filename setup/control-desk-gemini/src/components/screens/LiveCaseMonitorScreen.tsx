import React, { useState, useEffect } from 'react';
import { Language } from '../../types';
import { getT } from '../../i18n';
import { 
  Play, 
  RotateCcw, 
  Activity, 
  Terminal, 
  CheckCircle2, 
  AlertOctagon, 
  Clock, 
  ArrowLeft,
  ShieldCheck,
  Cpu,
  Layers
} from 'lucide-react';

interface LiveCaseMonitorScreenProps {
  lang: Language;
  onExit: () => void;
}

interface LiveLog {
  id: string;
  time: string;
  agent: string;
  level: 'INFO' | 'WARN' | 'ERROR' | 'SUCCESS';
  message: string;
}

export const LiveCaseMonitorScreen: React.FC<LiveCaseMonitorScreenProps> = ({
  lang,
  onExit,
}) => {
  const t = getT(lang);

  const [activeStep, setActiveStep] = useState<number>(9); // 0 to 9
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [logs, setLogs] = useState<LiveLog[]>([
    { id: '1', time: '04:15:21.102', agent: 'Agent-1 (DocIntel)', level: 'INFO', message: 'OCR ingest complete. Commercial invoice INV-8819 parsed (48 units).' },
    { id: '2', time: '04:15:21.442', agent: 'Agent-2 (Sanctions)', level: 'ERROR', message: 'MATCH: Consignee Shenzhen Micro-Optics on BIS Entity List (Supplement 4 to Part 744).' },
    { id: '3', time: '04:15:21.622', agent: 'Agent-3 (Classifier)', level: 'WARN', message: 'ECCN determined: 6A002.a.1. Cryogenic focal plane array. Proliferation sensitive.' },
    { id: '4', time: '04:15:22.132', agent: 'Agent-4 (End-User)', level: 'ERROR', message: 'Military affiliation flagged: Lab for Optoelectronic Defense Research.' },
    { id: '5', time: '04:15:22.419', agent: 'Agent-8 (Audit WORM)', level: 'SUCCESS', message: 'Cryptographic block committed: SHA-256 e4b9a1f8... CECO notified.' },
  ]);

  const agentsList = [
    { id: 1, name: 'Document Intelligence', key: 'DOC_INTEL', latency: '340ms' },
    { id: 2, name: 'Sanctions Screening', key: 'SANCTIONS', latency: '180ms' },
    { id: 3, name: 'Product Classification', key: 'CLASSIFIER', latency: '510ms' },
    { id: 4, name: 'End-User Assessment', key: 'END_USER', latency: '620ms' },
    { id: 5, name: 'End-Use Assessment', key: 'END_USE', latency: '440ms' },
    { id: 6, name: 'Risk Scoring Matrix', key: 'RISK_MATRIX', latency: '95ms' },
    { id: 7, name: 'Licence Determination', key: 'LICENCE', latency: '140ms' },
    { id: 8, name: 'Immutable Audit Trail', key: 'AUDIT_WORM', latency: '80ms' },
    { id: 9, name: 'Compliance Intelligence', key: 'EXEC_INTEL', latency: '780ms' },
  ];

  const handleStartSimulation = () => {
    setIsRunning(true);
    setActiveStep(1);
    setLogs([
      {
        id: Date.now().toString(),
        time: new Date().toISOString().substring(11, 23),
        agent: 'Orchestrator',
        level: 'INFO',
        message: 'New intake packet CD-DXB-2026-8819 received from Jebel Ali Port customs terminal. Sequence initiated.',
      },
    ]);
  };

  useEffect(() => {
    if (!isRunning) return;
    if (activeStep < 9) {
      const timer = setTimeout(() => {
        const nextStep = activeStep + 1;
        setActiveStep(nextStep);
        const agent = agentsList[nextStep - 1];
        setLogs((prev) => [
          ...prev,
          {
            id: Date.now().toString(),
            time: new Date().toISOString().substring(11, 23),
            agent: `Agent-${agent.id} (${agent.key})`,
            level: nextStep === 2 ? 'ERROR' : nextStep === 3 ? 'WARN' : 'INFO',
            message: `Execution complete in ${agent.latency}. Inferences evaluated and validated against policy bounds.`,
          },
        ]);
      }, 700);
      return () => clearTimeout(timer);
    } else {
      setIsRunning(false);
      setLogs((prev) => [
        ...prev,
        {
          id: Date.now().toString(),
          time: new Date().toISOString().substring(11, 23),
          agent: 'Agent-8 (WORM)',
          level: 'SUCCESS',
          message: 'All 9 agents sealed into immutable WORM ledger. Case ready for final officer determination.',
        },
      ]);
    }
  }, [isRunning, activeStep]);

  return (
    <div className="flex-1 flex flex-col h-screen bg-[#070A0F] text-[#E2E8F0] font-mono select-none overflow-hidden">
      {/* High-Density Bloomberg-style Terminal Topbar */}
      <div className="h-12 border-b border-[#1E293B] bg-[#0A0E17] px-4 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <button
            onClick={onExit}
            className="flex items-center gap-1 text-xs text-[#94A3B8] hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className={`w-3.5 h-3.5 ${lang === 'ar' ? 'rotate-180' : ''}`} />
            <span>{lang === 'ar' ? 'إنهاء المراقب' : 'Exit Monitor'}</span>
          </button>
          <span className="text-[#334155]">|</span>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping" />
            <span className="font-bold text-xs text-white tracking-wider">
              CONTROL DESK LIVE TELEMETRY ENGINE
            </span>
            <span className="text-[10px] text-[#64748B] bg-[#1E293B] px-1.5 py-0.5 rounded">
              NODE-GULF-01
            </span>
          </div>
        </div>

        {/* Telemetry Metrics */}
        <div className="hidden md:flex items-center gap-6 text-xs text-[#94A3B8]">
          <div>
            P95 LATENCY: <span className="text-white font-bold">1,820ms</span>
          </div>
          <div>
            THROUGHPUT: <span className="text-emerald-400 font-bold">42 tx/min</span>
          </div>
          <div>
            ACTIVE PACKET: <span className="text-blue-400 font-bold">CD-DXB-2026-8819</span>
          </div>
        </div>

        {/* Simulation Controls */}
        <div className="flex items-center gap-2">
          <button
            onClick={handleStartSimulation}
            disabled={isRunning}
            className="flex items-center gap-1.5 px-3 py-1 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded text-xs font-semibold cursor-pointer transition-colors"
          >
            <Play className="w-3 h-3" />
            <span>{lang === 'ar' ? 'تشغيل المحاكاة الحية' : 'Run Live Pipeline'}</span>
          </button>
          <button
            onClick={() => {
              setActiveStep(9);
              setIsRunning(false);
            }}
            className="p-1 rounded bg-[#1E293B] text-[#94A3B8] hover:text-white transition-colors cursor-pointer"
            title="Reset"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main Terminal Grid: 9 Agent Pipeline Grid (Top) + Live Event Log (Bottom) */}
      <div className="flex-1 flex flex-col p-4 gap-4 overflow-hidden">
        
        {/* 9 Agents Visual Flow Pipeline */}
        <div className="bg-[#0C121E] border border-[#1E293B] rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between text-xs text-[#94A3B8]">
            <span className="font-bold uppercase tracking-wider text-white">
              {lang === 'ar' ? 'حالة تنفيذ الوكلاء التسعة' : 'Sequential 9-Agent Execution Pipeline'}
            </span>
            <span>
              STEP {activeStep} / 9 · {isRunning ? 'PROCESSING' : 'IDLE / COMPLETE'}
            </span>
          </div>

          <div className="grid grid-cols-3 md:grid-cols-9 gap-2">
            {agentsList.map((agent) => {
              const isDone = agent.id < activeStep || (activeStep === 9 && !isRunning);
              const isCurrent = agent.id === activeStep && isRunning;
              return (
                <div
                  key={agent.id}
                  className={`p-2.5 rounded border transition-all text-xs flex flex-col justify-between h-24 ${
                    isCurrent
                      ? 'border-blue-500 bg-blue-950/40 text-blue-200 ring-1 ring-blue-500 animate-pulse'
                      : isDone
                      ? 'border-emerald-500/40 bg-emerald-950/20 text-emerald-300'
                      : 'border-[#1E293B] bg-[#0E1524] text-[#64748B]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[10px]">0{agent.id}</span>
                    {isCurrent ? (
                      <Clock className="w-3 h-3 text-blue-400 animate-spin" />
                    ) : isDone ? (
                      <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <span className="w-2 h-2 rounded-full bg-[#334155]" />
                    )}
                  </div>
                  <div className="font-bold text-[11px] leading-tight text-white line-clamp-2">
                    {agent.name}
                  </div>
                  <div className="text-[9px] text-[#64748B] flex justify-between">
                    <span>{agent.key}</span>
                    <span>{agent.latency}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Live Event Stream / Log Terminal */}
        <div className="flex-1 bg-[#06090E] border border-[#1E293B] rounded-lg p-3 flex flex-col min-h-0 font-mono text-xs">
          <div className="flex items-center justify-between pb-2 border-b border-[#1E293B] text-[11px] text-[#64748B]">
            <div className="flex items-center gap-2">
              <Terminal className="w-3.5 h-3.5 text-blue-400" />
              <span className="text-[#94A3B8] font-bold">REAL-TIME EXECUTION LOG STREAM</span>
            </div>
            <span>STDOUT / WORM ENCLAVE</span>
          </div>

          <div className="flex-1 overflow-y-auto space-y-1 pt-2">
            {logs.map((log) => (
              <div key={log.id} className="flex items-start gap-2 leading-relaxed">
                <span className="text-[#475569] shrink-0 font-mono text-[11px]">{log.time}</span>
                <span
                  className={`text-[10px] font-bold px-1 rounded shrink-0 ${
                    log.level === 'ERROR'
                      ? 'bg-red-950 text-red-400 border border-red-800'
                      : log.level === 'WARN'
                      ? 'bg-amber-950 text-amber-400 border border-amber-800'
                      : log.level === 'SUCCESS'
                      ? 'bg-emerald-950 text-emerald-400 border border-emerald-800'
                      : 'bg-blue-950 text-blue-400'
                  }`}
                >
                  {log.level}
                </span>
                <span className="text-[#94A3B8] shrink-0 font-semibold">{log.agent}:</span>
                <span className="text-[#CBD5E1] break-all">{log.message}</span>
              </div>
            ))}
          </div>
        </div>

      </div>
    </div>
  );
};
