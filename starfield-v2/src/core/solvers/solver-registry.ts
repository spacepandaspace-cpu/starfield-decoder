import type { OpticsChamberConfig } from '../types/level-schema.ts';
import type {
  IPhysicsSolver,
  OpticsFieldPayload,
  PhysicsDiscipline,
} from '../types/physics-contract.ts';
import { ImagingOpticsSolver } from './optics/imaging-solver.ts';
import { OpticsSolver } from './optics/optics-solver.ts';

type AnyPhysicsSolver = IPhysicsSolver<unknown, unknown>;

const opticsSolverInstance = new OpticsSolver();
const imagingOpticsSolverInstance = new ImagingOpticsSolver();

const registry = new Map<PhysicsDiscipline, AnyPhysicsSolver>([
  ['optics', opticsSolverInstance as unknown as AnyPhysicsSolver],
]);

export function registerSolver<TConfig, TFieldPayload>(
  solver: IPhysicsSolver<TConfig, TFieldPayload>,
): void {
  registry.set(solver.discipline, solver as unknown as AnyPhysicsSolver);
}

export function getSolver(discipline: 'optics'): IPhysicsSolver<OpticsChamberConfig, OpticsFieldPayload>;
export function getSolver(discipline: PhysicsDiscipline): AnyPhysicsSolver;
export function getSolver(discipline: PhysicsDiscipline): AnyPhysicsSolver {
  const solver = registry.get(discipline);
  if (!solver) {
    throw new Error(`No physics solver registered for discipline: ${discipline}`);
  }
  return solver;
}

export function getOpticsSolver(): OpticsSolver {
  return opticsSolverInstance;
}

export function getImagingOpticsSolver(): ImagingOpticsSolver {
  return imagingOpticsSolverInstance;
}

export function listRegisteredDisciplines(): PhysicsDiscipline[] {
  return Array.from(registry.keys());
}
