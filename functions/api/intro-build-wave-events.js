import { createBuildWaveIntroduction } from "../_lib/build-wave-introduction.js";

export const onRequestPost=({request,env})=>createBuildWaveIntroduction(env).receive(request);
