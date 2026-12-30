import { createBrowserRouter, Navigate } from "react-router-dom";

import { AppLayout } from "@/components/layout/AppLayout";
import { LoginPage } from "@/features/auth/LoginPage";
import { PeoplePage } from "@/features/auth/PeoplePage";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { PrivacyPage, TermsPage } from "@/features/legal/LegalPages";
import { EmptyState } from "@/components/ui/States";
import { BenchmarkDetailPage } from "@/features/benchmarks/BenchmarkDetailPage";
import { BenchmarksPage } from "@/features/benchmarks/BenchmarksPage";
import { ComparePage } from "@/features/compare/ComparePage";
import { ConfigDetailPage } from "@/features/configs/ConfigDetailPage";
import { ConfigEditorPage } from "@/features/configs/ConfigEditorPage";
import { AddScorePage } from "@/features/external/AddScorePage";
import { ConfigsPage } from "@/features/configs/ConfigsPage";
import { CollectionPage } from "@/features/datasets/CollectionPage";
import { EvaluatorsPage } from "@/features/evaluators/EvaluatorsPage";
import { JudgeEditorPage } from "@/features/evaluators/JudgeEditorPage";
import { PromptEditorPage } from "@/features/prompts/PromptEditorPage";
import { PromptsPage } from "@/features/prompts/PromptsPage";
import { DatasetDetailPage } from "@/features/datasets/DatasetDetailPage";
import { DatasetsPage } from "@/features/datasets/DatasetsPage";
import { ExperimentDetailPage } from "@/features/experiments/ExperimentDetailPage";
import { SourcesPage } from "@/features/external/SourcesPage";
import { ExperimentsPage } from "@/features/experiments/ExperimentsPage";
import { AddMachinePage } from "@/features/gpu/AddMachinePage";
import { GpuMachinesPage } from "@/features/gpu/GpuMachinesPage";
import { MachineDetailPage } from "@/features/gpu/MachineDetailPage";
import { NewExperimentPage } from "@/features/experiments/NewExperimentPage";
import { ImportPage } from "@/features/imports/ImportPage";
import { NewImportPage } from "@/features/imports/NewImportPage";
import { BoardPage } from "@/features/leaderboard/BoardPage";
import { LeaderboardPage } from "@/features/leaderboard/LeaderboardPage";
import { MethodologyPage } from "@/features/methodology/MethodologyPage";
import { ModelDetailPage } from "@/features/models/ModelDetailPage";
import { AddModelPage } from "@/features/models/AddModelPage";
import { ModelsPage } from "@/features/models/ModelsPage";
import { CatalogPage } from "@/features/catalog/CatalogPage";
import { CostCalculatorPage } from "@/features/cost/CostCalculatorPage";
import { TrashPage } from "@/features/trash/TrashPage";
import { RunPage } from "@/features/runs/RunPage";
import { SamplePage } from "@/features/runs/SampleInspector";

export const router = createBrowserRouter([
  { path: "/login", element: <LoginPage /> },
  { path: "/privacy", element: <PrivacyPage /> },
  { path: "/terms", element: <TermsPage /> },
  {
    element: (
      <RequireAuth>
        <AppLayout />
      </RequireAuth>
    ),
    children: [
      { path: "/", element: <LeaderboardPage /> },
      { path: "/benchmarks", element: <BenchmarksPage /> },
      { path: "/benchmarks/:key", element: <BenchmarkDetailPage /> },
      { path: "/leaderboard/:slug", element: <BoardPage /> },
      { path: "/models", element: <ModelsPage /> },
      { path: "/catalog", element: <CatalogPage /> },
      { path: "/cost", element: <CostCalculatorPage /> },
      { path: "/models/new", element: <AddModelPage /> },
      { path: "/models/:slug", element: <ModelDetailPage /> },
      { path: "/models/:slug/scores/new", element: <AddScorePage /> },
      { path: "/compare", element: <ComparePage /> },
      { path: "/configs", element: <ConfigsPage /> },
      { path: "/configs/new", element: <ConfigEditorPage /> },
      { path: "/configs/:key", element: <ConfigDetailPage /> },
      { path: "/configs/:key/edit", element: <ConfigEditorPage /> },
      { path: "/evaluators", element: <EvaluatorsPage /> },
      { path: "/evaluators/judges/new", element: <JudgeEditorPage key="new" /> },
      { path: "/evaluators/judges/:slug", element: <JudgeEditorPage key="edit" /> },
      { path: "/prompts", element: <PromptsPage /> },
      { path: "/prompts/new", element: <PromptEditorPage key="new" /> },
      { path: "/prompts/:slug", element: <PromptEditorPage key="edit" /> },
      { path: "/experiments", element: <ExperimentsPage /> },
      { path: "/experiments/new", element: <NewExperimentPage /> },
      { path: "/experiments/:id", element: <ExperimentDetailPage /> },
      { path: "/runs/:id", element: <RunPage /> },
      { path: "/runs/:id/samples/:jobId", element: <SamplePage /> },
      { path: "/datasets", element: <DatasetsPage /> },
      { path: "/datasets/import", element: <NewImportPage /> },
      { path: "/datasets/:slug", element: <DatasetDetailPage /> },
      { path: "/collections/:slug", element: <CollectionPage /> },
      { path: "/imports", element: <Navigate to="/datasets?tab=imports" replace /> },
      { path: "/imports/:id", element: <ImportPage /> },
      { path: "/sources", element: <SourcesPage /> },
      { path: "/gpu", element: <GpuMachinesPage /> },
      { path: "/gpu/new", element: <AddMachinePage /> },
      { path: "/gpu/:id", element: <MachineDetailPage /> },
      { path: "/trash", element: <TrashPage /> },
      { path: "/settings", element: <Navigate to="/settings/people" replace /> },
      { path: "/settings/people", element: <PeoplePage /> },
      { path: "/methodology", element: <MethodologyPage /> },
      { path: "*", element: <EmptyState title="Page not found" description="This page does not exist." /> },
    ],
  },
]);
