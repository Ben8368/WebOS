import { handleCoreRequest } from "./api-handler.js";

export default {
  fetch(request, env) {
    return handleCoreRequest(request, env);
  },
};
