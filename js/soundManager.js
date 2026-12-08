'use strict';

// Generates and plays synthesized audio tones for feedback.
export class SoundManager {
    constructor() {
        this.enabled = true;
        this.contextSource = null;
    }

    // The tones play through the same audio output as the recorded words (js/audioManager.js), so a phone
    // has one output to start and to recover, not two.
    useContext(source) {
        this.contextSource = source;
    }

    get audioContext() {
        try { return this.contextSource ? this.contextSource() : null; } catch { return null; }
    }

    resumeAudioContext() {
        const ctx = this.audioContext;
        if (ctx && ctx.state !== 'running') { try { ctx.resume?.()?.catch?.(() => {}); } catch {} }
    }

    playSuccessSound() {
        if (!this.enabled) return;
        this.resumeAudioContext();
        const frequencies = [523.25, 659.25, 783.99];
        frequencies.forEach((freq, i) => {
            setTimeout(() => this.playTone(freq, 0.1, 'sine'), i * 100);
        });
    }

    playCorrectAnswer() {
        if (!this.enabled) return;
        this.resumeAudioContext();
        this.playTone(880, 0.15, 'sine');
        setTimeout(() => this.playTone(1108.73, 0.1, 'sine'), 100);
    }

    playWrongAnswer() {
        if (!this.enabled) return;
        this.resumeAudioContext();
        this.playTone(440, 0.2, 'triangle', 0.3);
        setTimeout(() => this.playTone(369.99, 0.15, 'triangle', 0.2), 150);
    }

    playAchievement() {
        if (!this.enabled) return;
        this.resumeAudioContext();
        const melody = [523.25, 659.25, 783.99, 1046.50];
        melody.forEach((freq, i) => {
            setTimeout(() => this.playTone(freq, 0.2, 'sine'), i * 150);
        });
        setTimeout(() => {
            for (let i = 0; i < 5; i++) {
                setTimeout(() => this.playTone(2093 + Math.random() * 200, 0.05, 'sine', 0.3), i * 50);
            }
        }, 600);
    }

    playTone(frequency, duration, waveType = 'sine', volume = 0.1) {
        const ctx = this.enabled ? this.audioContext : null;
        // Not while the output is stopped: the tones would pile up and all sound at once when it starts again.
        if (!ctx || ctx.state !== 'running') return;
        try {
            const oscillator = ctx.createOscillator();
            const gainNode = ctx.createGain();
            oscillator.connect(gainNode);
            gainNode.connect(ctx.destination);
            oscillator.frequency.setValueAtTime(frequency, ctx.currentTime);
            oscillator.type = waveType;
            gainNode.gain.setValueAtTime(0, ctx.currentTime);
            gainNode.gain.linearRampToValueAtTime(volume, ctx.currentTime + 0.01);
            gainNode.gain.linearRampToValueAtTime(0, ctx.currentTime + duration);
            oscillator.start(ctx.currentTime);
            oscillator.stop(ctx.currentTime + duration);
        } catch {}
    }
}
