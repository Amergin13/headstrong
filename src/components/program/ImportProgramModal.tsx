import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Upload, X } from 'lucide-react';
import { ExerciseDefinition } from '../../engine/types';
import {
  ParsedProgramImport,
  SkippedProgramRow,
  describeProgramImport,
  describeProgramImportError,
  describeSkippedRow,
  parseProgramSpreadsheet,
} from '../../services/spreadsheetProgramImport';
import {
  CompetitorCsvImportResult,
  parseTrainingImportArchiveOrText,
} from '../../services/competitorCsvImport';
import { triggerHaptic } from '../../utils/haptics';
import { useUnits } from '../../utils/unitsContext';
import { HeaderActionButton } from '../common/Header';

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
  /** Offered when a program file can't be read: carry on without one. */
  onBuildInstead?: () => void;
  onClose: () => void;
}

type ProgramFileResult =
  | { kind: 'reading'; fileName: string }
  | { kind: 'found'; parsed: ParsedProgramImport }
  | { kind: 'failed'; file: File; title: string; message: string; skippedRows: SkippedProgramRow[]; isWorkoutLog: boolean };

const MIN_PROCESSING_TOAST_MS = 650;

/**
 * Single-purpose, zero-configuration importer modal for either:
 * - `initialMode === 'history'`: Import training history (automatic format, unit, and catalog matching)
 * - `initialMode === 'spreadsheet'`: Import training program (phases, workouts and sets read from the sheet)
 *
 * A training history runs in the background: a processing toast, then a completion toast from the parent.
 * A program stays open and says what it found, what it left out or why it couldn't read the file; the athlete
 * confirms before anything is saved.
 */
export const ImportProgramModal: React.FC<ImportProgramModalProps> = ({
  exerciseCatalog,
  bodyweightKg,
  initialMode,
  onImport,
  onImportHistory,
  onNotify,
  onBuildInstead,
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
  const [result, setResult] = useState<ProgramFileResult | null>(null);

  const handleHistoryFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void importHistoryFile(file);
  };

  const importHistoryFile = async (file: File) => {
    if (!onImportHistory) return;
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

    triggerHaptic('medium');
    setResult({ kind: 'reading', fileName: file.name });

    const options = {
      programName: file.name.replace(/\.(csv|tsv|txt)$/i, '').replace(/[_-]+/g, ' ').trim() || 'Imported Program',
      exerciseCatalog,
      importHistory: true,
      preferHistoricalStartDate: true,
      defaultWeightUnit: units.unit,
    };
    try {
      const content = await file.text();
      let parsed = parseProgramSpreadsheet(content, options);
      if (parsed.summary.combinedDumbbellWarning) {
        parsed = parseProgramSpreadsheet(content, { ...options, halveCombinedTwoHandDumbbells: true });
      }
      triggerHaptic('success');
      setResult({ kind: 'found', parsed });
    } catch (err) {
      setResult({ kind: 'failed', file, ...describeProgramImportError(err) });
    }
  };

  /** Nothing is saved until the athlete has seen what was read. */
  const importFoundProgram = (parsed: ParsedProgramImport) => {
    const name = programName.trim();
    onClose();
    onImport?.(name ? { ...parsed, savedPlan: { ...parsed.savedPlan, name }, summary: { ...parsed.summary, programName: name } } : parsed, {
      activateProgram: true,
      importHistory: true,
    });
  };

  const isHistory = mode === 'history';
  const found = result?.kind === 'found' ? describeProgramImport(result.parsed) : null;
  const skippedRows = result?.kind === 'found' ? result.parsed.summary.skippedRows : result?.kind === 'failed' ? result.skippedRows : [];
  const chooseFile = () => {
    triggerHaptic('light');
    (isHistory ? historyFileInputRef : programFileInputRef).current?.click();
  };
  // Stacked for a program, whose labels are too long to sit side by side on a phone.
  const buttonWidth = isHistory ? 'flex-1' : 'w-full';
  const primaryStyle = { background: 'var(--color-action-primary-bg)', color: 'var(--color-action-primary-fg)' };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isHistory ? 'Import training history' : 'Import training program'}
      className="wk fixed inset-0 z-[60] flex items-center justify-center p-4 backdrop-blur-sm"
      style={{ background: 'var(--color-bg-scrim)' }}
    >
      <div className="wk-card wk-sheet w-full max-w-lg max-h-[90vh] shadow-2xl flex flex-col overflow-hidden">
        <div className="wk-sheet-header">
          <div className="wk-card-header">
            <h3 className="wk-h1 min-w-0">{isHistory ? 'Import training history' : 'Import training program'}</h3>
            <HeaderActionButton icon={X} label="Close importer" onClick={() => onClose()} />
          </div>
        </div>
        <div className="wk-sheet-body">
          {!result && (
            <p className="wk-body">{isHistory ? 'Select an export file from your previous training app or log. Treise automatically detects the format, converts units, matches exercises, and documents your best 1-rep maxes and heaviest sets.' : 'Choose a .csv or .tsv file. Treise reads your workouts, exercises, sets and rep targets, then sets your starting weights.'}</p>
          )}

          <div role="status" className="flex flex-col gap-2 empty:hidden">
            {result?.kind === 'reading' && <p className="wk-body">{`Processing training program "${result.fileName}"…`}</p>}
            {found && (
              <>
                <h4 className="wk-title">{found.title}</h4>
                <p className="wk-body">{found.found}</p>
                {found.notes.map((note) => (
                  <p key={note} className="wk-caption">{note}</p>
                ))}
              </>
            )}
            {result?.kind === 'failed' && (
              <>
                <h4 className="wk-title">{result.title}</h4>
                <p className="wk-body">{result.message}</p>
                {result.isWorkoutLog && canHistory && <p className="wk-body">Import it as a workout log to add those sets to your history.</p>}
              </>
            )}
          </div>

          {skippedRows.length > 0 && (
            <ul className="wk-raised wk-caption flex flex-col gap-1 max-h-40 overflow-y-auto" aria-label="Rows left out" tabIndex={0}>
              {skippedRows.map((r) => (
                <li key={r.row}>{describeSkippedRow(r)}</li>
              ))}
            </ul>
          )}

        {!result && <div
          className="wk-raised flex flex-col gap-2"
          style={{
            background: 'var(--color-bg-canvas)',
            border: '1px solid var(--color-border-subtle)',
          }}
        >
          <div className="wk-label">
            {isHistory ? 'Automatic processing' : 'What your file needs'}
          </div>
          {isHistory ? (
            <ul className="wk-caption flex flex-col gap-1" style={{ color: 'var(--color-text-secondary)' }}>
              <li>• Unpacks .zip archives and reads .csv, .tsv, or .json files privately on your device</li>
              <li>• Detects kg or lb units automatically and skips duplicate sessions</li>
              <li>• Documents your best 1-rep maxes, heaviest sets, and personalized starting loads</li>
            </ul>
          ) : (
            <ul className="wk-caption flex flex-col gap-1" style={{ color: 'var(--color-text-secondary)' }}>
              <li>• Name your columns Exercise, Sets and Reps</li>
              <li>• Add Day, Week, Weight, Rest, Tempo or Notes columns if you use them</li>
              <li>• Check what Treise read before you import it</li>
            </ul>
          )}
        </div>}

        {result?.kind === 'found' && (
          <div>
            <label htmlFor="import-program-name" className="wk-meta-title block mb-1">
              Program name (optional)
            </label>
            <input
              id="import-program-name"
              type="text"
              value={programName}
              onChange={(e) => setProgramName(e.target.value)}
              placeholder={result.parsed.savedPlan.name}
              className="wk-field"
            />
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

        <div className={isHistory ? 'flex items-center gap-2' : 'flex flex-col-reverse gap-2'}>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              if (result?.kind === 'failed' && onBuildInstead) onBuildInstead();
              else if (result?.kind === 'found') chooseFile();
              else onClose();
            }}
            className={`wk-btn-secondary ${buttonWidth}`}
          >
            {result?.kind === 'found' ? 'Choose another file' : result?.kind === 'failed' && onBuildInstead ? 'Build a program instead' : 'Cancel'}
          </button>
          {result?.kind === 'found' ? (
            <button type="button" onClick={() => importFoundProgram(result.parsed)} className={`wk-button ${buttonWidth}`} style={primaryStyle}>
              {skippedRows.length ? 'Use what was read' : 'Import program'}
            </button>
          ) : result?.kind === 'failed' && result.isWorkoutLog && canHistory ? (
            <button type="button" onClick={() => void importHistoryFile(result.file)} className={`wk-button ${buttonWidth}`} style={primaryStyle}>
              Import workout log
            </button>
          ) : (
            <button
              type="button"
              onClick={chooseFile}
              disabled={result?.kind === 'reading'}
              className={`wk-button ${buttonWidth} inline-flex items-center justify-center gap-2`}
              style={primaryStyle}
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              <span>{isHistory ? 'Choose training file' : result ? 'Choose another file' : 'Choose program file'}</span>
            </button>
          )}
        </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
