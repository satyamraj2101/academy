// GET /api/academy/sims -> the simulator catalogue. Public: anyone can see what they can practise.
import { corsResponse, corsOptionsResponse } from '../auth/middleware';
import { MISSIONS, findMission } from '../_simPacks';
import { missionCard } from '../_simEngine';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

export const onRequestGet: PagesFunction = async () => {
  const missions = MISSIONS.map(m => missionCard(m, findMission(m.id)!.world));
  return corsResponse({ missions });
};
