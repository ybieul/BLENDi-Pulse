// CP-N2.1 — Dia | Progresso | Listas. Cada botão é uma "tab" acessível com o
// estado selecionado anunciado. As âncoras do tutorial dos botões Progresso
// (track.history) e Listas (track.shoppingLists) ficam aqui.
// CP-R1 — desenho do controle segmentado ÚNICO do kit (components/surface);
// os testIDs (diary-segment-*) e as âncoras continuam os mesmos. Também
// resolve a pendência de fonte do R0 (peso sem família no rótulo escolhido).

import type { ReactNode } from 'react';

import { TutorialAnchor } from '../../features/tutorial/TutorialAnchor';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import type { DiarySegment } from '../../navigation/types';
import { SegmentedControl } from '../surface/SegmentedControl';

const SEGMENTS: ReadonlyArray<DiarySegment> = ['day', 'progress', 'lists'];

export interface DiarySegmentedControlProps {
  value: DiarySegment;
  onChange: (segment: DiarySegment) => void;
}

export function DiarySegmentedControl({ value, onChange }: DiarySegmentedControlProps) {
  const { t } = useAppTranslation();

  // Âncoras escritas por extenso (o teste do catálogo as procura assim).
  const renderSlot = (segment: DiarySegment, node: ReactNode) => {
    if (segment === 'progress') return <TutorialAnchor id="track.history">{node}</TutorialAnchor>;
    if (segment === 'lists') return <TutorialAnchor id="track.shoppingLists">{node}</TutorialAnchor>;
    return node;
  };

  return (
    <TutorialAnchor id="diary.segments">
      <SegmentedControl
        options={SEGMENTS.map(segment => ({ value: segment, label: t(`diary.segments.${segment}`) }))}
        value={value}
        onChange={onChange}
        accessibilityLabel={t('diary.segments.label')}
        testIDPrefix="diary-segment"
        renderSlot={renderSlot}
      />
    </TutorialAnchor>
  );
}
