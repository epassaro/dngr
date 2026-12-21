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

#pragma once

#include <functional>
#include <string>

#include "transport.h"

namespace teg
{

/** \brief A transport without file descriptor, fed by the embedder.
 *
 * Incoming bytes are pushed with feed() and handed out line by line through
 * read_line(). Outgoing bytes go to the sink callback. Used by the
 * WebAssembly build, where the bytes travel through WebRTC data channels or
 * in-page message queues instead of sockets.
 */
class QueueTransport final: public Transport {
public:
	using Sink = std::function<void(char const *data, std::size_t len)>;

	using CloseHook = std::function<void()>;

	explicit QueueTransport(Sink sink, CloseHook on_close = {});

	/// Append received bytes.
	void feed(char const *data, std::size_t len);

	/// Mark the remote side as gone: once the buffer is drained,
	/// read_line() returns 0 (end of file).
	void feed_eof();

	/// True when read_line() would return without blocking: a full line is
	/// buffered, or the connection reached end of file.
	bool readable() const;

	bool closed() const;

	int fd() const override;
	ssize_t read_line(void *buffer, std::size_t maxlen) override;
	bool write(char const *data, std::size_t len) override;
	void close() override;

private:
	Sink sink_;
	CloseHook on_close_;
	std::string in_;
	bool eof_{false};
	bool closed_{false};
};

}
