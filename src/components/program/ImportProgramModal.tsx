import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileSpreadsheet, History, Upload, X } from 'lucide-react';
import { ExerciseDefinition } from '../../engine/types';
import {
  ParsedProgramImport,
  parseProgramSpreadsheet,
} from '../../services/spreadsheetProgramImport';
import {
  CompetitorCsvImportResult,
  parseTrainingImportArchiveOrText,
} from '../../services/competitorCsvImport';
import { triggerHaptic } from '../../utils/haptics';
import { useUnits } from '../../utils/unitsContext';

export type ImportModalMode = 'history' | 'spreadsheet';

export interface ImportToastNotification {
  tag: string;
  message: string;
  title?: string;
}

interface ImportProgramModalProps {
  exerciseCatalog: ExerciseDefinition[];
  bodyweightKg?: number;
  initialMode?: ImportModalMode;
  onImport?: (parsed: ParsedProgramImport, opts: { activateProgram: boolean; importHistory: boolean }) => void;
  onImportHistory?: (parsed: CompetitorCsvImportResult) => void;
  onNotify?: (toast: ImportToastNotification) => void;
  onClose: () => void;
}

const MIN_PROCESSING_TOAST_MS = 650;

/**
 * Single-purpose, zero-configuration importer modal for either:
 * - `initialMode === 'history'`: Import training history (automatic format, unit, and catalog matching)
 * - `initialMode === 'spreadsheet'`: Import training program (automatic phase, workout, and set parsing)
 *
 * Emits a processing toast immediately once a file is selected, then runs automatic client-side
 * processing and finishes with a completion toast via the parent handler.
 */
export const ImportProgramModal: React.FC<ImportProgramModalProps> = ({
  exerciseCatalog,
  bodyweightKg,
  initialMode,
  onImport,
  onImportHistory,
  onNotify,
  onClose,
}) => {
  const units = useUnits();
  const programFileInputRef = useRef<HTMLInputElement>(null);
  const historyFileInputRef = useRef<HTMLInputElement>(null);
  const canSpreadsheet = Boolean(onImport);
  const canHistory = Boolean(onImportHistory);
  const mode: ImportModalMode =
    initialMode ?? (canHistory && !canSpreadsheet ? 'history' : 'spreadsheet');

  const [programName, setProgramName] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);

  const handleHistoryFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportHistory) return;

    setFileError(null);
    triggerHaptic('medium');

    const fileName = file.name;
    const catalog = exerciseCatalog;
    const bw = bodyweightKg;
    const defaultUnit = units.unit;
    const notifyFn = onNotify;
    const importHistoryFn = onImportHistory;

    notifyFn?.({
      tag: 'Processing training data',
      message: `Processing "${fileName}" — matching exercises and calculating your lift maxes…`,
    });
    onClose();

    const startedAt = Date.now();
    try {
      const buf = await file.arrayBuffer();
      const parsed = await parseTrainingImportArchiveOrText(new Uint8Array(buf), fileName, {
        exerciseCatalog: catalog,
        bodyweightKg: bw,
        defaultWeightUnit: defaultUnit,
        autoNormalizeTwoHandDumbbells: true,
        enableAiMapping: true,
      });
      const elapsed = Date.now() - startedAt;
      if (elapsed < MIN_PROCESSING_TOAST_MS) {
        await new Promise((resolve) => setTimeout(resolve, MIN_PROCESSING_TOAST_MS - elapsed));
      }
      triggerHaptic('success');
      importHistoryFn(parsed);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Could not process the selected training file.';
      notifyFn?.({
        tag: 'Import could not complete',
        message: msg,
      });
    }
  };

  const handleProgramFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImport) return;

    setFileError(null);
    triggerHaptic('medium');

    const fileName = file.name;
    const derivedName =
      programName.trim() ||
      fileName.replace(/\.(csv|tsv|txt)$/i, '').replace(/[_-]+/g, ' ').trim() ||
      'Imported Program';
    const catalog = exerciseCatalog;
    const notifyFn = onNotify;
    const importProgramFn = onImport;

    notifyFn?.({
      tag: 'Processing training program',
      message: `Processing "${fileName}" — building your workouts and schedule…`,
    });
    onClose();

    const startedAt = Date.now();
    try {
      const content = await file.text();
      let parsed = parseProgramSpreadsheet(content, {
        programName: derivedName,
        exerciseCatalog: catalog,
        importHistory: true,
        preferHistoricalStartDate: true,
      });
      if (parsed.summary.combinedDumbbellWarning) {
        parsed = parseProgramSpreadsheet(content, {
          programName: derivedName,
          exerciseCatalog: catalog,
          importHistory: true,
          preferHistoricalStartDate: true,
          halveCombinedTwoHandDumbbells: true,
        });
      }
      const elapsed = Date.now() - startedAt;
      if (elapsed < MIN_PROCESSING_TOAST_MS) {
        await new Promise((resolve) => setTimeout(resolve, MIN_PROCESSING_TOAST_MS - elapsed));
      }
      triggerHaptic('success');
      importProgramFn(parsed, { activateProgram: true, importHistory: true });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Could not parse the selected program spreadsheet.';
      notifyFn?.({
        tag: 'Import could not complete',
        message: msg,
      });
    }
  };

  const isHistory = mode === 'history';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isHistory ? 'Import training history' : 'Import training program'}
      className="wk fixed inset-0 z-[60] flex items-center justify-center p-4 backdrop-blur-sm"
      style={{ background: 'var(--color-bg-scrim)' }}
    >
      <div className="wk-card w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-2xl flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className="w-10 h-10 flex items-center justify-center shrink-0 rounded-lg"
              style={{
                background: 'var(--wk-pill)',
                color: 'var(--color-accent-primary)',
                border: '1px solid var(--color-border-subtle)',
              }}
            >
              {isHistory ? (
                <History className="w-5 h-5" aria-hidden="true" />
              ) : (
                <FileSpreadsheet className="w-5 h-5" aria-hidden="true" />
              )}
            </div>
            <div>
              <h3 className="wk-h1">
                {isHistory ? 'Import training history' : 'Import training program'}
              </h3>
              <p className="wk-body mt-1">
                {isHistory
                  ? 'Select an export file from your previous training app or log. Treise automatically detects the format, converts units, matches exercises, and documents your best 1-rep maxes and heaviest sets.'
                  : 'Select your program spreadsheet (.csv or .tsv). Treise automatically parses your phases, workouts, sets, and rep ranges, and scales your starting weights.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onClose();
            }}
            aria-label="Close importer"
            className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full border flex items-center justify-center transition-colors shrink-0"
            style={{
              background: 'var(--wk-raised)',
              borderColor: 'var(--color-border-strong)',
              color: 'var(--color-text-secondary)',
            }}
          >
            <X className="w-5 h-5 stroke-[2]" />
          </button>
        </div>

        <div
          className="wk-raised flex flex-col gap-2"
          style={{
            background: 'var(--color-bg-canvas)',
            border: '1px solid var(--color-border-subtle)',
          }}
        >
          <div className="wk-label" style={{ color: 'var(--color-accent-primary)' }}>
            Automatic processing
          </div>
          {isHistory ? (
            <ul className="wk-caption flex flex-col gap-1" style={{ color: 'var(--color-text-secondary)' }}>
              <li>• Unpacks .zip archives and reads .csv, .tsv, or .json files privately on your device</li>
              <li>• Detects kg or lb units automatically and skips duplicate sessions</li>
              <li>• Documents your best 1-rep maxes, heaviest sets, and personalized starting loads</li>
            </ul>
          ) : (
            <ul className="wk-caption flex flex-col gap-1" style={{ color: 'var(--color-text-secondary)' }}>
              <li>• Reads phases, workout schedule, exercises, sets, rep targets, tempo, and rest</li>
              <li>• Imports any completed sets logged inside the sheet into your training history</li>
              <li>• Activates your program and calibrates Day 1 working loads automatically</li>
            </ul>
          )}
        </div>

        {!isHistory && (
          <div>
            <label htmlFor="import-program-name" className="wk-meta-title block mb-1">
              Program name (optional)
            </label>
            <input
              id="import-program-name"
              type="text"
              value={programName}
              onChange={(e) => setProgramName(e.target.value)}
              placeholder="Auto-named from file"
              className="wk-field"
            />
          </div>
        )}

        {fileError && (
          <div
            className="wk-raised wk-caption"
            style={{
              background: 'var(--color-status-danger-soft)',
              color: 'var(--color-status-danger)',
            }}
          >
            {fileError}
          </div>
        )}

        <input
          ref={historyFileInputRef}
          type="file"
          accept=".zip,.csv,.tsv,.txt,.json,application/zip,text/csv,text/tab-separated-values,application/json,text/plain"
          onChange={handleHistoryFileChange}
          className="hidden"
          aria-label="Choose training history export file"
        />

        <input
          ref={programFileInputRef}
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
          onChange={handleProgramFileChange}
          className="hidden"
          aria-label="Choose training program file"
        />

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onClose();
            }}
            className="wk-btn-secondary flex-1"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              if (isHistory) {
                historyFileInputRef.current?.click();
              } else {
                programFileInputRef.current?.click();
              }
            }}
            className="wk-button flex-1 inline-flex items-center justify-center gap-2"
            style={{
              background: 'var(--color-action-primary-bg)',
              color: 'var(--color-action-primary-fg)',
            }}
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            <span>{isHistory ? 'Choose training file' : 'Choose program file'}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
