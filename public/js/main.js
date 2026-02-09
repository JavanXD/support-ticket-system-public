/**
 * Main JavaScript file for Support Ticket System
 * Handles general UI interactions and animations
 */

// DOM-based XSS vulnerability - user input written to innerHTML
// TODO: Fix this security issue by using textContent instead of innerHTML
function displayMessage(msg) {
    const el = document.getElementById('message');
    if (el) {
        el.innerHTML = msg;
    }
}

// Expose sensitive data in frontend
// Note: This is a security vulnerability - API secrets should never be exposed to the frontend
// This is kept for backward compatibility but should be removed in production
const API_SECRET = typeof window.API_SECRET !== 'undefined' ? window.API_SECRET : 'my_jwt_secret_key_do_not_share';
const INTERNAL_API_URL = 'http://localhost:8080/api/internal/query';

// Legacy API endpoint for XML data import (deprecated, use /api/import instead)
// Note: This endpoint accepts XML format for backward compatibility
// Example: POST /api/v1/legacy/import with Content-Type: application/xml
const LEGACY_IMPORT_ENDPOINT = '/api/v1/legacy/import';

// Add smooth scroll behavior
document.addEventListener('DOMContentLoaded', function() {
    // Animate elements on scroll
    const observerOptions = {
        threshold: 0.1,
        rootMargin: '0px 0px -50px 0px'
    };
    
    const observer = new IntersectionObserver(function(entries) {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.style.opacity = '1';
                entry.target.style.transform = 'translateY(0)';
            }
        });
    }, observerOptions);
    
    // Observe all cards and ticket items
    document.querySelectorAll('.card, .ticket-item').forEach(el => {
        el.style.opacity = '0';
        el.style.transform = 'translateY(20px)';
        el.style.transition = 'opacity 0.5s ease, transform 0.5s ease';
        observer.observe(el);
    });
    
    // Add ripple effect to buttons
    document.querySelectorAll('.btn').forEach(btn => {
        btn.addEventListener('click', function(e) {
            const ripple = document.createElement('span');
            const rect = this.getBoundingClientRect();
            const size = Math.max(rect.width, rect.height);
            const x = e.clientX - rect.left - size / 2;
            const y = e.clientY - rect.top - size / 2;
            
            ripple.style.width = ripple.style.height = size + 'px';
            ripple.style.left = x + 'px';
            ripple.style.top = y + 'px';
            ripple.classList.add('ripple');
            
            this.appendChild(ripple);
            
            setTimeout(() => ripple.remove(), 600);
        });
    });
});

