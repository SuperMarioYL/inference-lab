// Replay the checkout's actual codec and commit tracker on synthetic inputs.
// Run with tools/refresh.py. Nothing here opens a model service or storage backend.
#include <cassert>
#include <cmath>
#include <cstring>
#include <iostream>
#include <iomanip>
#include <string_view>
#include <vector>
#include "block_tracker.h"
#include "tunstall_bf16.h"

static float as_float(uint16_t bits) {
    uint32_t word = static_cast<uint32_t>(bits) << 16;
    float value;
    std::memcpy(&value, &word, sizeof(value));
    return value;
}

template<class T>
static void dump_slice(const T* data, size_t count) {
    std::cout << '[';
    for (size_t i = 0; i < count; ++i) {
        if (i) std::cout << ',';
        std::cout << static_cast<unsigned int>(data[i]);
    }
    std::cout << ']';
}

static void codec(size_t count, bool wide) {
    std::vector<uint16_t> input(count), decoded(count);
    std::vector<uint8_t> output(count * 2 + 4096);
    // Keep the sign and mantissa constant across experiments, vary only exponent entropy.
    uint32_t state = 12345;
    for (size_t i = 0; i < count; ++i) {
        state = 1664525u * state + 1013904223u;
        const uint16_t exponent = wide ? 112 + (state >> 27) : 126 + (state >> 30);
        input[i] = (exponent << 7) | ((state >> 8) & 127) | ((state & 1) << 15);
    }
    input[0] = 0x3fc0;
    int encoded = TunstallCompressBF16(output.data(), input.data(), count);
    assert(encoded == 0);
    const bool dynamic = output[count/2] == TS_MODE_DYNAMIC;
    int restored = TunstallDecompressBF16(decoded.data(), output.data(), count);
    assert(restored == 0);
    size_t changed = 0;
    double maxRel = 0;
    for (size_t i=0; i<count; ++i) {
        if (input[i] != decoded[i]) ++changed;
        const double original = as_float(input[i]);
        double error = std::abs((as_float(decoded[i]) - original) / original);
        maxRel = std::max(maxRel, error);
    }
    std::cout << "{\"count\":" << count << ",\"wide\":" << (wide?"true":"false")
              << ",\"encoding\":\"" << (dynamic?"Tunstall":"FP8-like")
              << "\",\"changed\":" << changed << ",\"maxRel\":" << std::setprecision(10)
              << maxRel << ",\"input\":";
    dump_slice(input.data(), 16);
    std::cout << ",\"output\":";
    dump_slice(output.data(), 16);
    std::cout << ",\"middle\":";
    dump_slice(output.data()+count/2, 16);
    std::cout << ",\"restored\":";
    dump_slice(decoded.data(), 16);
    std::cout << "}";
}

static void check_commit(size_t n) {
    UC::PosixStore::BlockCommitTracker tracker;
    tracker.Setup(n);
    UC::Detail::BlockId id{};
    // Last numbered shard first, duplicate completion, then all but index 0.
    assert(!tracker.MarkDone(id,n-1,41));
    assert(!tracker.MarkDone(id,n-1,41));
    for (size_t i=1; i<n-1; ++i) assert(!tracker.MarkDone(id,i,41));
    assert(!tracker.MarkDone(id,0,42));
    assert(!tracker.MarkDone(id,n,41));
    assert(tracker.MarkDone(id,0,41));
    for (size_t i=1;i<n-1;++i) assert(!tracker.MarkDone(id,i,42));
    assert(tracker.MarkDone(id,n-1,42));
}

int main() {
    check_commit(32);
    check_commit(65);
    check_commit(128);
    std::cout << "{\"tracker\":[32,65,128],\"codec\":[";
    codec(4096,false); std::cout << ',';
    codec(262144,false); std::cout << ',';
    codec(262144,true);
    std::cout << "]}\n";
}
