package com.lcms.agent.lifecycle;

import java.util.concurrent.atomic.AtomicReference;

/** Giữ trạng thái vòng đời của Agent (STARTING → ... → RUNNING, lỗi → ERROR → RECONNECTING). */
public final class LifecycleManager {
    private final AtomicReference<AgentState> state = new AtomicReference<>(AgentState.STARTING);

    public AgentState get() { return state.get(); }

    public void set(AgentState next) {
        AgentState prev = state.getAndSet(next);
        if (prev != next) System.out.println("[lifecycle] " + prev + " -> " + next);
    }
}
