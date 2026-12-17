// apps/mobile/src/features/diet/model/dietDraftValidation.ts
// CP-N3.2 (riscos B6, A3, G3) — O rascunho pode ser salvo? Antes do PUT:
//   1. putDietPlanSchema.safeParse(draftToPutInput(rascunho)) — o MESMO schema
//      da API (rótulos, referência, all_days, dieta vazia, faixas…);
//   2. itens que não dão conta (computeDietDraftTotals → problems) — a API
//      recusaria o PUT com 400 só com o caminho (A4).
// Cada problema vira um `DietDraftIssue` com os IDS (refeição, opção, item,
// tipo de dia) e o campo — a tela acha o campo pelo id, não pelo índice.
// O mesmo mapeador traduz os `errors[]` do 400 da API (field = caminho).

import { DIET_DEFAULT_DAY_TYPE_ID, putDietPlanSchema, type PutDietPlanInput } from '@blendi/shared';

import type { DietFieldError } from '../api/dietServiceError';
import { draftToPutInput, type DietDraftState } from './dietDraft';
import type { DietDraftTotalsResult } from './dietDraftTotals';

/** Mensagens próprias da dieta (chaves i18n em `diet.errors.*` e `diet.unresolved.*`). */
export const DIET_DRAFT_MESSAGES = {
  emptyPlan: 'diet.errors.emptyPlan',
  authorRequired: 'diet.errors.authorRequired',
  quantityPositive: 'diet.errors.quantityPositive',
  duplicateDayTypeName: 'diet.errors.duplicateDayTypeName',
  weekdayTaken: 'diet.errors.weekdayTaken',
  weekdaysRequired: 'diet.errors.weekdaysRequired',
  mealNameRequired: 'diet.errors.mealNameRequired',
  itemLoading: 'diet.errors.itemLoading',
} as const;

/** Chave i18n do motivo de um item fora da soma (DIET_ITEM_PROBLEM_CODES). */
export function dietUnresolvedMessageKey(code: string): string {
  return `diet.unresolved.${code}`;
}

/**
 * CP-N3.3 (Tarefa 0) — Mensagem de um erro do 400: com `reason` (item sem
 * conta), o motivo (diet.unresolved.*); sem, a mensagem da API.
 */
export function dietFieldErrorMessage(error: Pick<DietFieldError, 'message' | 'reason'>): string {
  return error.reason !== undefined ? dietUnresolvedMessageKey(error.reason) : error.message;
}

export interface DietDraftIssue {
  /** Caminho do schema (índices), como a API manda em errors[].field. */
  path: ReadonlyArray<string | number>;
  /** Chave i18n ou JSON de faixa (traduzir com translateValidationMessage). */
  message: string;
  mealId?: string;
  optionId?: string;
  itemId?: string;
  dayTypeId?: string;
  /** Campo dentro da entidade: 'name', 'time', 'quantity', 'totals.protein'… */
  field?: string;
}

export interface DietDraftValidation {
  ok: boolean;
  issues: DietDraftIssue[];
  /** Primeira mensagem por chave (dietIssueKey). */
  byKey: Readonly<Record<string, string>>;
}

export interface DietIssueTarget {
  mealId?: string;
  optionId?: string;
  itemId?: string;
  dayTypeId?: string;
  field?: string;
}

/** Chave estável de um campo/entidade: 'meal:<id>/option:<id>/item:<id>#quantity'. */
export function dietIssueKey(target: DietIssueTarget): string {
  const parts = [
    target.dayTypeId !== undefined ? `dayType:${target.dayTypeId}` : null,
    target.mealId !== undefined ? `meal:${target.mealId}` : null,
    target.optionId !== undefined ? `option:${target.optionId}` : null,
    target.itemId !== undefined ? `item:${target.itemId}` : null,
  ].filter((part): part is string => part !== null);
  const base = parts.length > 0 ? parts.join('/') : 'plan';
  return target.field ? `${base}#${target.field}` : base;
}

type PathSegment = string | number;

/** Caminho com índices → ids do conteúdo enviado (o mesmo corpo que foi validado). */
export function issueFromPath(input: PutDietPlanInput, path: ReadonlyArray<PathSegment>, message: string): DietDraftIssue {
  const issue: DietDraftIssue = { path, message };
  const [head, index, ...rest] = path;
  if (head === 'dayTypes' && typeof index === 'number') {
    const dayType = input.dayTypes[index];
    if (dayType) issue.dayTypeId = dayType.id;
    if (rest.length > 0) issue.field = rest.join('.');
    return issue;
  }
  if (head === 'meals' && typeof index === 'number') {
    const meal = input.meals?.[index];
    if (meal) issue.mealId = meal.id;
    const [optionsKey, optionIndex, ...optionRest] = rest;
    if (optionsKey === 'options' && typeof optionIndex === 'number') {
      const option = meal?.options[optionIndex];
      if (option) issue.optionId = option.id;
      const [itemsKey, itemIndex, ...itemRest] = optionRest;
      if (itemsKey === 'items' && typeof itemIndex === 'number') {
        const item = option?.items?.[itemIndex];
        if (item) issue.itemId = item.id;
        if (itemRest.length > 0) issue.field = itemRest.join('.');
      } else if (optionRest.length > 0) {
        issue.field = optionRest.join('.');
      }
    } else if (rest.length > 0) {
      issue.field = rest.join('.');
    }
    return issue;
  }
  if (path.length > 0) issue.field = path.join('.');
  return issue;
}

function valueAt(input: unknown, path: ReadonlyArray<PathSegment>): unknown {
  return path.reduce<unknown>(
    (current, segment) => (current !== null && typeof current === 'object' ? (current as Record<PathSegment, unknown>)[segment] : undefined),
    input,
  );
}

/** Troca a mensagem genérica do schema pela própria da dieta quando ajuda (B6, G3, A2). */
function friendlyMessage(input: PutDietPlanInput, issue: DietDraftIssue): string {
  const { path, message } = issue;
  if (path.length === 1 && path[0] === 'meals') return DIET_DRAFT_MESSAGES.emptyPlan;
  if (path.length === 1 && path[0] === 'author') return DIET_DRAFT_MESSAGES.authorRequired;
  if (issue.field === 'quantity') {
    const value = valueAt(input, path);
    if (typeof value === 'number' && Number.isFinite(value) && value <= 0) return DIET_DRAFT_MESSAGES.quantityPositive;
  }
  if (issue.dayTypeId !== undefined && issue.field === 'name' && message === 'errors.validation.invalid_option') {
    return DIET_DRAFT_MESSAGES.duplicateDayTypeName;
  }
  if (issue.dayTypeId !== undefined && issue.dayTypeId !== DIET_DEFAULT_DAY_TYPE_ID && issue.field?.startsWith('weekdays')) {
    return issue.field === 'weekdays' ? DIET_DRAFT_MESSAGES.weekdaysRequired : DIET_DRAFT_MESSAGES.weekdayTaken;
  }
  if (issue.mealId !== undefined && issue.optionId === undefined && issue.field === 'name' && message === 'errors.validation.required') {
    return DIET_DRAFT_MESSAGES.mealNameRequired;
  }
  return message;
}

function finish(issues: DietDraftIssue[]): DietDraftValidation {
  const byKey: Record<string, string> = {};
  for (const issue of issues) {
    const key = dietIssueKey(issue);
    if (!(key in byKey)) byKey[key] = issue.message;
  }
  return { ok: issues.length === 0, issues, byKey };
}

/**
 * Valida o rascunho inteiro. `totals` = computeDietDraftTotals do mesmo
 * rascunho (itens que não dão conta bloqueiam o salvar — A3).
 */
export function validateDietDraft(state: DietDraftState, totals: DietDraftTotalsResult): DietDraftValidation {
  const input = draftToPutInput(state);
  const issues: DietDraftIssue[] = [];
  const parsed = putDietPlanSchema.safeParse(input);
  if (!parsed.success) {
    for (const zodIssue of parsed.error.issues) {
      const issue = issueFromPath(input, zodIssue.path, zodIssue.message);
      issues.push({ ...issue, message: friendlyMessage(input, issue) });
    }
  }
  for (const problem of totals.problems) {
    const mealIndex = input.meals?.findIndex(meal => meal.id === problem.mealId) ?? -1;
    const optionIndex = mealIndex >= 0 ? (input.meals?.[mealIndex]?.options.findIndex(option => option.id === problem.optionId) ?? -1) : -1;
    issues.push({
      path: ['meals', mealIndex, 'options', optionIndex, 'items', problem.itemIndex],
      message: problem.loading ? DIET_DRAFT_MESSAGES.itemLoading : dietUnresolvedMessageKey(problem.unresolved),
      mealId: problem.mealId,
      optionId: problem.optionId,
      ...(problem.itemId !== null && { itemId: problem.itemId }),
    });
  }
  return finish(issues);
}

/** `errors[]` do 400 da API (field 'meals.0.options.1.items.2') → issues com ids. */
export function issuesFromFieldErrors(state: DietDraftState, errors: ReadonlyArray<DietFieldError>): DietDraftValidation {
  const input = draftToPutInput(state);
  return finish(
    errors.map(error => {
      const path = error.field
        .split('.')
        .filter(segment => segment.length > 0)
        .map(segment => (/^\d+$/.test(segment) ? Number(segment) : segment));
      const issue = issueFromPath(input, path, dietFieldErrorMessage(error));
      return { ...issue, message: error.reason !== undefined ? issue.message : friendlyMessage(input, issue) };
    }),
  );
}
