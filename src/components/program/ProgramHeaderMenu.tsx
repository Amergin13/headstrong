import React from 'react';
import { FileSpreadsheet, History, Layers, Plus } from 'lucide-react';
import { triggerHaptic } from '../../utils/haptics';
import { OverflowMenu, OverflowMenuItem } from '../common/Header';

interface ProgramHeaderMenuProps {
  onOpenImportSpreadsheet: () => void;
  onOpenImportHistory?: () => void;
  onOpenChangeProgram: () => void;
  onOpenCreateExercise?: () => void;
}

/**
 * 3-dots overflow menu for the Program page header (matches Workout & Progress headers):
 * exposes separate explicit actions to import a training program, import training history,
 * switch programs, or add a custom exercise.
 */
export const ProgramHeaderMenu: React.FC<ProgramHeaderMenuProps> = ({
  onOpenImportSpreadsheet,
  onOpenImportHistory,
  onOpenChangeProgram,
  onOpenCreateExercise,
}) => {
  const items: OverflowMenuItem[] = [
    {
      id: 'import-program',
      label: 'Import training program',
      icon: <FileSpreadsheet className="w-4 h-4 stroke-[2]" aria-hidden="true" />,
      onSelect: () => {
        triggerHaptic('light');
        onOpenImportSpreadsheet();
      },
    },
  ];

  if (onOpenImportHistory) {
    items.push({
      id: 'import-history',
      label: 'Import training history',
      icon: <History className="w-4 h-4 stroke-[2]" aria-hidden="true" />,
      onSelect: () => {
        triggerHaptic('light');
        onOpenImportHistory();
      },
    });
  }

  items.push({
    id: 'change',
    label: 'Change program',
    icon: <Layers className="w-4 h-4 stroke-[2]" aria-hidden="true" />,
    onSelect: () => {
      triggerHaptic('light');
      onOpenChangeProgram();
    },
  });

  if (onOpenCreateExercise) {
    items.push({
      id: 'create-exercise',
      label: 'Add custom exercise',
      icon: <Plus className="w-4 h-4 stroke-[2]" aria-hidden="true" />,
      onSelect: () => {
        triggerHaptic('light');
        onOpenCreateExercise();
      },
    });
  }

  // Sits in the header row like the Workout page's menu: no positioned or transformed wrapper, which
  // would put the open menu in its own layer under the cards below.
  return (
    <OverflowMenu
      triggerAriaLabel={`Program options: ${items.map((i) => i.label.toLowerCase()).join(', ')}`}
      menuAriaLabel="Program options"
      items={items}
    />
  );
};
