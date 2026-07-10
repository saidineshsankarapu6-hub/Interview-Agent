import 'dart:ui';

import 'package:flutter/material.dart';

/// A dark backdrop with two soft, blurred gradient "aurora" blobs — used behind
/// the auth and dashboard screens to give them depth.
class AuroraBackground extends StatelessWidget {
  final Widget child;
  const AuroraBackground({super.key, required this.child});

  @override
  Widget build(BuildContext context) {
    return Container(
      color: const Color(0xFF070A12),
      child: Stack(
        children: [
          Positioned(top: -130, left: -90, child: _blob(const Color(0xFF6366F1))),
          Positioned(bottom: -150, right: -90, child: _blob(const Color(0xFFD946EF))),
          Positioned(top: 220, right: -120, child: _blob(const Color(0xFF22D3EE), 0.18)),
          child,
        ],
      ),
    );
  }

  Widget _blob(Color c, [double opacity = 0.32]) => ImageFiltered(
        imageFilter: ImageFilter.blur(sigmaX: 90, sigmaY: 90),
        child: Container(
          width: 330,
          height: 330,
          decoration: BoxDecoration(shape: BoxShape.circle, color: c.withOpacity(opacity)),
        ),
      );
}

/// A frosted "glass" surface (translucent gradient + hairline border).
class GlassCard extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;
  final double radius;
  final VoidCallback? onTap;
  const GlassCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.radius = 20,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final card = ClipRRect(
      borderRadius: BorderRadius.circular(radius),
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 12, sigmaY: 12),
        child: Container(
          padding: padding,
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [Colors.white.withOpacity(0.07), Colors.white.withOpacity(0.02)],
            ),
            borderRadius: BorderRadius.circular(radius),
            border: Border.all(color: Colors.white.withOpacity(0.10)),
          ),
          child: child,
        ),
      ),
    );
    if (onTap == null) return card;
    return InkWell(onTap: onTap, borderRadius: BorderRadius.circular(radius), child: card);
  }
}

/// A primary gradient button with a soft glow.
class GradientButton extends StatelessWidget {
  final String label;
  final VoidCallback? onPressed;
  final EdgeInsetsGeometry padding;
  const GradientButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.padding = const EdgeInsets.symmetric(vertical: 15),
  });

  @override
  Widget build(BuildContext context) {
    return Opacity(
      opacity: onPressed == null ? 0.6 : 1,
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          onTap: onPressed,
          borderRadius: BorderRadius.circular(14),
          child: Ink(
            decoration: BoxDecoration(
              gradient: const LinearGradient(colors: [Color(0xFF6366F1), Color(0xFF8B5CF6), Color(0xFFD946EF)]),
              borderRadius: BorderRadius.circular(14),
              boxShadow: [BoxShadow(color: const Color(0xFF7C3AED).withOpacity(0.45), blurRadius: 22, offset: const Offset(0, 8))],
            ),
            child: Container(
              padding: padding,
              alignment: Alignment.center,
              child: Text(label, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15, color: Colors.white)),
            ),
          ),
        ),
      ),
    );
  }
}
