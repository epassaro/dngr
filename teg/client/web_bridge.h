/* Tenes Empanadas Graciela
 *
 * This program is free software; you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation; only version 2 of the License
 */

#pragma once

namespace teg::client
{

struct ClientState;

/// Give \p state a connection whose bytes go to the embedding JavaScript.
void web_attach_transport(ClientState& state);

/// The state given to web_attach_transport(), or nullptr.
ClientState *web_client_state();

}
