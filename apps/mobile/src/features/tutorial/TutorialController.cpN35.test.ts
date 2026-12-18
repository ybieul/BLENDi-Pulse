// CP-N3.5 (Tarefa 2) — tour por tema, condições de dieta e o ciclo do tour
// (beginTour/endTour devolvem as pilhas do Diário ao fim).
import { TutorialController } from './TutorialController';
import { loadTutorialContent } from './tutorialApi';
import { TutorialProgressSync } from './tutorialProgressSync';
import { createTutorialStorage } from './tutorialStorage';
import type { TutorialUserContext } from './tutorial.types';
import {
  TEST_CONTENT_INPUT,
  TEST_MARKERS,
  createFakeEnvironment,
  createFakeServer,
  createFakeTelemetry,
  createMemoryAppStorage,
  testSupport,
  until,
} from './testUtils/tutorialTestKit';

const text = (label: string) => ({
  en: { title: `${label} Title`, body: `${label} body.` },
  'pt-BR': { title: `${label} título`, body: `${label} texto.` },
});

const CONTENT = {
  ...TEST_CONTENT_INPUT,
  steps: [
    ...TEST_CONTENT_INPUT.steps,
    { id: 'test.dietEmpty', topic: 'diet', order: 90, screen: 'Me', anchor: 'test.anchorMe', condition: 'noDiet', addedInVersion: 1, text: text('Diet Empty') },
    { id: 'test.dietPlan', topic: 'diet', order: 91, screen: 'Me', anchor: 'test.anchorMe', condition: 'hasDiet', addedInVersion: 1, text: text('Diet Plan') },
    { id: 'test.dietAll', topic: 'diet', order: 92, screen: 'Blend', anchor: 'test.anchorBlend', addedInVersion: 1, text: text('Diet All') },
  ],
};

async function setup(context: Partial<TutorialUserContext> = {}, online = true) {
  const server = createFakeServer(CONTENT);
  server.online = online;
  const storage = createTutorialStorage(createMemoryAppStorage());
  const env = createFakeEnvironment();
  const telemetry = createFakeTelemetry();
  const sync = new TutorialProgressSync('user-n35', storage, server);
  const controller = new TutorialController({
    userId: 'user-n35',
    context: { isPro: false, blendiOwnership: 'blendi', ...context },
    locale: 'en',
    markers: TEST_MARKERS,
    env,
    telemetry,
    sync,
    loadContent: async () => (await loadTutorialContent(server, storage, CONTENT))?.content ?? null,
    support: testSupport,
  });
  await controller.init();
  return { controller, sync, env, server, telemetry, storage };
}

type H = Awaited<ReturnType<typeof setup>>;
const stepId = (h: H) => h.controller.getState().step?.id;
const showing = (h: H, id: string) => until(() => h.controller.getState().phase === 'showing' && stepId(h) === id);

describe('CP-N3.5 — tour por tema', () => {
  it('roda só as etapas do tema (sem abertura nem fechamento do tour completo)', async () => {
    const h = await setup();
    h.env.currentScreen = 'Me';
    expect(h.controller.startTopic('profile')).toBe(true);
    await showing(h, 'test.me');
    expect(h.controller.getState()).toMatchObject({ mode: 'topic', topic: 'profile', total: 1 });
    expect(h.telemetry.events).toContainEqual({ event: 'tutorial_topic_started', properties: { topic: 'profile', steps: 1 } });
  });

  it('ao concluir: marca o tema como visto sem status nem ponto de retomada, e volta para Me', async () => {
    const h = await setup();
    h.controller.startTopic('blend');
    await showing(h, 'test.blend');
    h.controller.next();
    await until(() => !h.controller.getState().isRunning);
    await until(() => !h.sync.hasPending);

    const patch = h.server.patches[h.server.patches.length - 1];
    expect(patch?.seenStepIds).toEqual(['test.blend']);
    expect(patch).not.toHaveProperty('status');
    expect(patch).not.toHaveProperty('lastStepId');
    expect(h.server.progress.completedAt).toBeNull();
    expect(h.server.progress.skippedAt).toBeNull();
    expect(h.env.navigations[h.env.navigations.length - 1]).toBe('Me');
    expect(h.controller.getState().topic).toBeNull();
  });

  it('pular o tema também marca só o tema, sem dispensar o tour completo', async () => {
    const h = await setup();
    h.controller.startTopic('blend');
    await showing(h, 'test.blend');
    h.controller.skip();
    await until(() => !h.sync.hasPending);
    expect(h.server.progress.skippedAt).toBeNull();
    expect(h.server.progress.seenStepIds).toEqual(['test.blend']);
  });

  it('tema que inclui etapa com condição falsa: ela entra no "visto" (não volta como novidade)', async () => {
    const h = await setup({ isPro: false });
    h.env.currentScreen = 'Me';
    h.controller.startTopic('profile');
    await showing(h, 'test.me');
    h.controller.next();
    await until(() => !h.controller.getState().isRunning);
    await until(() => !h.sync.hasPending);
    expect([...h.server.progress.seenStepIds].sort()).toEqual(['test.me', 'test.proOnly']);
  });

  it('sem rede: a lista de temas sai da cópia embutida e o tema roda', async () => {
    const h = await setup({}, false);
    expect(h.controller.getTopicsSnapshot().topics.map(item => item.topic)).toEqual(['home', 'diet', 'blend', 'profile']);
    expect(h.controller.startTopic('blend')).toBe(true);
    await showing(h, 'test.blend');
  });

  it('tema sem etapa que se aplica não começa', async () => {
    const h = await setup();
    expect(h.controller.startTopic('pulseAi')).toBe(false);
    expect(h.controller.getState().isRunning).toBe(false);
  });

  it('beginTour no início e endTour no fim (tema, tour completo e pular)', async () => {
    const h = await setup();
    h.controller.startTopic('blend');
    await showing(h, 'test.blend');
    expect(h.env.toursBegun).toBe(1);
    h.controller.next();
    await until(() => !h.controller.getState().isRunning);
    expect(h.env.toursEnded).toBe(1);

    h.env.currentScreen = 'Home';
    h.controller.replay();
    await showing(h, 'test.welcome');
    expect(h.env.toursBegun).toBe(2);
    h.controller.skip();
    expect(h.env.toursEnded).toBe(2);
  });
});

describe('CP-N3.5 — condições hasDiet / noDiet', () => {
  it('sem dieta: o tema dieta tem a etapa noDiet e a de todos', async () => {
    const h = await setup({ hasDiet: false });
    expect(h.controller.getTopicsSnapshot().topics).toContainEqual({ topic: 'diet', steps: 2 });
    h.controller.startTopic('diet');
    await showing(h, 'test.dietEmpty');
  });

  it('com dieta: troca para a etapa hasDiet, e a página Tutoriais é avisada', async () => {
    const h = await setup({ hasDiet: false });
    const listener = jest.fn();
    const unsubscribe = h.controller.subscribePlan(listener);
    h.controller.updateContext({ isPro: false, blendiOwnership: 'blendi', hasDiet: true }, 'en');
    expect(listener).toHaveBeenCalled();
    unsubscribe();
    h.controller.startTopic('diet');
    await showing(h, 'test.dietPlan');
  });

  it('hasDiet indefinido (dieta ainda carregando) conta como sem dieta', async () => {
    const h = await setup({});
    h.controller.startTopic('diet');
    await showing(h, 'test.dietEmpty');
  });

  it('o tour completo conta o total com abertura e fechamento', async () => {
    const h = await setup({ hasDiet: true });
    const snapshot = h.controller.getTopicsSnapshot();
    const byTopic = snapshot.topics.reduce((sum, item) => sum + item.steps, 0);
    expect(snapshot.fullTourSteps).toBeGreaterThan(byTopic);
  });
});
