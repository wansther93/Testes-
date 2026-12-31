import React, { useState, useRef } from 'react';
import { useBackLayer } from '../hooks/useBackNavigation';
import {
  X,
  Download,
  Upload,
  FileSpreadsheet,
  ShieldCheck,
  AlertCircle,
  Loader2,
  FileCode2,
} from 'lucide-react';
import type { Anime } from '../types';
import {
  exportAnimesToJson,
  exportAnimesToCsv,
  importAnimesFromJson,
} from '../services/animeService';

interface BackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  animes: Anime[];
  userId: string;
}

export const BackupModal: React.FC<BackupModalProps> = ({
  isOpen,
  onClose,
  animes,
  userId,
}) => {
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [message, setMessage] = useState<{ text: string; type: 'success' | 'warning' | 'error' } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useBackLayer(isOpen, onClose);

  if (!isOpen) return null;

  const handleExportJson = () => {
    try {
      exportAnimesToJson(animes);
      setMessage({
        text: `Backup completo (.JSON) com ${animes.length} ${animes.length === 1 ? 'anime' : 'animes'} baixado com sucesso!`,
        type: 'success',
      });
    } catch {
      setMessage({ text: 'Erro ao gerar backup JSON.', type: 'error' });
    }
  };

  const handleExportCsv = () => {
    try {
      exportAnimesToCsv(animes);
      setMessage({ text: 'Planilha CSV exportada com sucesso!', type: 'success' });
    } catch {
      setMessage({ text: 'Erro ao gerar planilha CSV.', type: 'error' });
    }
  };

  const handleLocalFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImporting(true);
    setProgress(null);
    setMessage(null);

    try {
      const text = await file.text();
      const result = await importAnimesFromJson(userId, text, (current, total) => {
        setProgress({ current, total });
      });

      const parts: string[] = [];
      if (result.importedCount > 0) {
        parts.push(
          `${result.importedCount} ${result.importedCount === 1 ? 'anime restaurado' : 'animes restaurados'}`
        );
      }
      if (result.skippedCount > 0) {
        parts.push(
          `${result.skippedCount} ${result.skippedCount === 1 ? 'pulado (já existia ou inválido)' : 'pulados (já existiam ou inválidos)'}`
        );
      }
      if (result.failedCount > 0) {
        parts.push(
          `${result.failedCount} ${result.failedCount === 1 ? 'falhou' : 'falharam'}`
        );
      }

      const summary = parts.length > 0 ? parts.join(', ') + '.' : 'Nenhum anime encontrado para restaurar.';

      if (result.failedCount > 0) {
        setMessage({
          text: `${summary} Você pode importar o mesmo arquivo novamente para tentar os que falharam (sem duplicar os já salvos).`,
          type: result.importedCount > 0 ? 'warning' : 'error',
        });
      } else if (result.importedCount === 0 && result.skippedCount > 0) {
        setMessage({
          text: `Nenhum anime novo adicionado — ${summary}`,
          type: 'warning',
        });
      } else {
        setMessage({
          text: `Backup processado com sucesso: ${summary}`,
          type: 'success',
        });
      }
    } catch (err: any) {
      console.error(err);
      setMessage({
        text: err?.message || 'Erro ao importar backup. Verifique se o arquivo JSON é válido.',
        type: 'error',
      });
    } finally {
      setImporting(false);
      setProgress(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const progressPercent =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.current / progress.total) * 100))
      : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/90">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center text-white shadow-lg shadow-indigo-600/30">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Backup da Lista</h3>
              <p className="text-xs text-slate-400">Exporte e restaure sua coleção completa do WanimeList</p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={importing}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto custom-scrollbar flex-1">
          {message && (
            <div
              role="alert"
              className={`p-3.5 rounded-2xl text-xs flex items-center gap-2.5 border ${
                message.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : message.type === 'warning'
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}
            >
              {message.type === 'success' ? (
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <AlertCircle
                  className={`w-4 h-4 shrink-0 ${
                    message.type === 'warning' ? 'text-amber-400' : 'text-rose-400'
                  }`}
                />
              )}
              <span className="font-medium leading-relaxed">{message.text}</span>
            </div>
          )}

          {/* Export JSON */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3 hover:border-slate-700 transition-colors">
            <div>
              <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                <FileCode2 className="w-4 h-4 text-indigo-400" />
                <span>Backup Completo (.JSON)</span>
              </h4>
              <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                Salva todos os {animes.length} {animes.length === 1 ? 'anime' : 'animes'} com temporadas, arcos, notas, duração, excluídos, capas e histórico.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportJson}
              disabled={importing}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 shadow-sm disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Baixar</span>
            </button>
          </div>

          {/* Import JSON */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3 hover:border-slate-700 transition-colors">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Upload className="w-4 h-4 text-amber-400" />
                  <span>Restaurar Backup (.JSON)</span>
                </h4>
                <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                  Restaura sua lista em qualquer conta do WanimeList e pula automaticamente animes que já existem nela.
                </p>
              </div>
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleLocalFileChange}
                  className="hidden"
                  id="file-upload-backup"
                />
                <label
                  htmlFor="file-upload-backup"
                  className={`px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                    importing ? 'opacity-50 pointer-events-none' : ''
                  }`}
                >
                  {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  <span>Importar</span>
                </label>
              </div>
            </div>

            {importing && progress && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-[11px] text-slate-300">
                  <span>Restaurando {progress.current} de {progress.total}...</span>
                  <span className="font-bold text-indigo-300">{progressPercent}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-indigo-500 transition-all duration-150"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Export CSV */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3 hover:border-slate-700 transition-colors">
            <div>
              <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                <span>Planilha Excel / CSV</span>
              </h4>
              <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                Exporta uma cópia em planilha para consulta no Excel ou Google Planilhas (apenas visualização).
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={importing}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 shadow-sm disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Exportar</span>
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-950/90 border-t border-slate-800 flex justify-between items-center text-xs text-slate-400">
          <span>Compatível com backups antigos e novos (.JSON)</span>
          <button
            onClick={onClose}
            disabled={importing}
            className="px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold transition-colors cursor-pointer disabled:opacity-40"
          >
            Concluir
          </button>
        </div>
      </div>
    </div>
  );
};
