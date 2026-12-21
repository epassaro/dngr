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

#include "queue_transport.h"

#include <cstring>
#include <utility>

namespace teg
{

QueueTransport::QueueTransport(Sink sink, CloseHook on_close)
	: sink_{std::move(sink)}
	, on_close_{std::move(on_close)}
{
}

void QueueTransport::feed(char const *data, std::size_t len)
{
	if(!closed_) {
		in_.append(data, len);
	}
}

void QueueTransport::feed_eof()
{
	eof_ = true;
}

bool QueueTransport::readable() const
{
	if(closed_) {
		return false;
	}
	return eof_ || in_.find('\n') != std::string::npos;
}

bool QueueTransport::closed() const
{
	return closed_;
}

int QueueTransport::fd() const
{
	return -1;
}

ssize_t QueueTransport::read_line(void *buffer, std::size_t maxlen)
{
	if(closed_ || maxlen == 0) {
		return -1;
	}

	auto const nl = in_.find('\n');
	if(nl == std::string::npos) {
		if(!eof_) {
			// Same contract as net_readline() on a non-blocking descriptor:
			// nothing complete to read yet. Callers only read when readable().
			return -1;
		}
		// End of file. Like net_readline(), a trailing partial line is lost.
		return 0;
	}

	std::size_t const linelen = nl + 1;
	std::size_t const n = linelen < maxlen - 1 ? linelen : maxlen - 1;
	std::memcpy(buffer, in_.data(), n);
	static_cast<char *>(buffer)[n] = 0;
	in_.erase(0, n);
	return static_cast<ssize_t>(n);
}

bool QueueTransport::write(char const *data, std::size_t len)
{
	if(closed_ || !sink_) {
		return false;
	}
	sink_(data, len);
	return true;
}

void QueueTransport::close()
{
	if(closed_) {
		return;
	}
	closed_ = true;
	in_.clear();
	if(on_close_) {
		// The hook may destroy this object's owner: move it out first.
		auto hook = std::move(on_close_);
		hook();
	}
}

}
