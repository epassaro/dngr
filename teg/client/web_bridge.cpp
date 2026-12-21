/* Tenes Empanadas Graciela
 *
 * This program is free software; you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation; only version 2 of the License
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 */

/**
 * @file web_bridge.cpp
 * Connection of a client (human or robot) to the server in the WebAssembly
 * build. Shared by tegclient and tegrobot.
 *
 * The embedding JavaScript delivers what the server sent with
 * teg_client_feed() / teg_client_hangup(), and receives what this client
 * sends through Module.onSend(text).
 */

#include <emscripten.h>

#include <memory>

#include "../common/queue_transport.h"
#include "client.h"
#include "web_bridge.h"

EM_JS(void, js_client_send, (char const *data, int len), {
	Module.onSend(UTF8ToString(data, len));
});

EM_JS(void, js_client_event, (char const *name), {
	if(Module.onEvent) Module.onEvent(UTF8ToString(name));
});

namespace teg::client
{

namespace
{
ClientState *g_state;
QueueTransport *g_transport;
}

ClientState *web_client_state()
{
	return g_state;
}

void web_event(char const *name)
{
	js_client_event(name);
}

namespace
{
int g_text_level = 0;
}

void web_set_text_level(int level)
{
	g_text_level = level;
}

int web_text_level()
{
	return g_text_level;
}

void web_attach_transport(ClientState& state)
{
	g_state = &state;
	auto transport = std::make_unique<QueueTransport>(
	[](char const *data, std::size_t len) {
		js_client_send(data, static_cast<int>(len));
	});
	g_transport = transport.get();
	state.connection = std::move(transport);
}

}

using namespace teg::client;

extern "C" {

EMSCRIPTEN_KEEPALIVE void teg_client_feed(char const *data, int len)
{
	if(!g_state || !g_state->connection || g_state->connection.get() != g_transport) {
		return;
	}
	g_transport->feed(data, static_cast<std::size_t>(len));
	// client_recv() may disconnect, which destroys the transport.
	while(g_state->connection && g_state->connection.get() == g_transport
	        && g_transport->readable()) {
		if(client_recv(*g_state) == TEG_STATUS_CONNCLOSED) {
			break;
		}
	}
}

EMSCRIPTEN_KEEPALIVE void teg_client_hangup()
{
	if(!g_state || !g_state->connection || g_state->connection.get() != g_transport) {
		return;
	}
	g_transport->feed_eof();
	client_recv(*g_state);
}

}
