/**
 * Login Modal JavaScript
 * Handles login modal functionality and AJAX form submission
 */

(function() {
    // Prevent redeclaration errors
    if (typeof window.loginModalInitialized !== 'undefined') {
        return;
    }
    window.loginModalInitialized = true;
    
    function openLoginModal(redirect) {
        const modal = document.getElementById('loginModal');
        if (!modal) return;
        const redirectInput = document.getElementById('modal-redirect');
        if (redirect && redirectInput) {
            redirectInput.value = redirect;
        }
        modal.classList.add('active');
        document.body.style.overflow = 'hidden';
        const usernameInput = document.getElementById('modal-username');
        if (usernameInput) {
            usernameInput.focus();
        }
    }
    
    function closeLoginModal() {
        const modal = document.getElementById('loginModal');
        if (!modal) return;
        modal.classList.remove('active');
        document.body.style.overflow = '';
        const errorDiv = document.getElementById('loginError');
        if (errorDiv) {
            errorDiv.style.display = 'none';
            errorDiv.classList.add('hidden');
        }
        const loginForm = document.getElementById('loginForm');
        if (loginForm) {
            loginForm.reset();
        }
    }
    
    // Make functions globally available
    window.openLoginModal = openLoginModal;
    window.closeLoginModal = closeLoginModal;
    
    // Wait for DOM to be ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initLoginModal);
    } else {
        initLoginModal();
    }
    
    function initLoginModal() {
        const loginModal = document.getElementById('loginModal');
        if (!loginModal) return;
        
        // Close modal when clicking outside
        loginModal.addEventListener('click', function(e) {
            if (e.target === this) {
                closeLoginModal();
            }
        });
        
        // Close modal on Escape key
        document.addEventListener('keydown', function(e) {
            if (e.key === 'Escape' && loginModal.classList.contains('active')) {
                closeLoginModal();
            }
        });
        
        // Handle form submission with AJAX
        const loginForm = document.getElementById('loginForm');
        if (loginForm) {
            loginForm.addEventListener('submit', function(e) {
                e.preventDefault();
                const errorDiv = document.getElementById('loginError');
                if (errorDiv) {
                    errorDiv.style.display = 'none';
                    errorDiv.classList.add('hidden');
                }
                
                // Get form values directly (avoid FormData to prevent multipart/form-data)
                const username = document.getElementById('modal-username').value;
                const password = document.getElementById('modal-password').value;
                const redirect = document.getElementById('modal-redirect').value;
                
                // Build URL-encoded body manually
                const params = new URLSearchParams();
                params.append('username', username);
                params.append('password', password);
                if (redirect) {
                    params.append('redirect', redirect);
                }
                
                const actionUrl = this.action + (redirect ? '?redirect=' + encodeURIComponent(redirect) : '');
                
                fetch(actionUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/x-www-form-urlencoded'
                    },
                    body: params.toString(),
                    credentials: 'include',
                    redirect: 'follow'
                })
                .then(response => {
                    const finalUrl = response.url || '';
                    const urlObj = new URL(finalUrl, window.location.origin);
                    const finalPath = urlObj.pathname;
                    
                    // If we were redirected away from /login, login was successful
                    if (finalPath !== '/login' && !finalPath.startsWith('/login')) {
                        closeLoginModal();
                        window.location.href = finalPath + urlObj.search;
                        return;
                    }
                    
                    // If we're still on /login, it means login failed - parse the error
                    if (response.status === 200) {
                        return response.text().then(html => {
                            const parser = new DOMParser();
                            const doc = parser.parseFromString(html, 'text/html');
                            
                            // Look for the error element in the rendered login page
                            const errorElement = doc.querySelector('.error');
                            
                            if (errorDiv) {
                                if (errorElement) {
                                    // Get the text content of the error element
                                    const errorText = errorElement.textContent.trim();
                                    if (errorText) {
                                        errorDiv.textContent = errorText;
                                        errorDiv.style.display = 'block';
                                        errorDiv.classList.remove('hidden');
                                    } else {
                                        // Fallback if error element exists but is empty
                                        errorDiv.textContent = 'Invalid username or password';
                                        errorDiv.style.display = 'block';
                                        errorDiv.classList.remove('hidden');
                                    }
                                } else {
                                    // No error element found, but we're on login page - default error
                                    errorDiv.textContent = 'Invalid username or password';
                                    errorDiv.style.display = 'block';
                                    errorDiv.classList.remove('hidden');
                                }
                            }
                        }).catch(err => {
                            console.error('Error parsing response:', err);
                            if (errorDiv) {
                                errorDiv.textContent = 'An error occurred. Please try again.';
                                errorDiv.style.display = 'block';
                                errorDiv.classList.remove('hidden');
                            }
                        });
                    } else if (response.status >= 300 && response.status < 400) {
                        // Redirect status code - try to get location
                        let location = redirect || '/dashboard';
                        try {
                            const locationHeader = response.headers.get('Location');
                            if (locationHeader) {
                                location = locationHeader;
                            }
                        } catch (e) {
                            // Location header not accessible
                        }
                        closeLoginModal();
                        window.location.href = location;
                    } else {
                        // Other error status codes
                        if (errorDiv) {
                            errorDiv.textContent = 'An error occurred. Please try again.';
                            errorDiv.style.display = 'block';
                            errorDiv.classList.remove('hidden');
                        }
                    }
                })
                .catch(error => {
                    console.error('Login error:', error);
                    if (errorDiv) {
                        errorDiv.textContent = 'An error occurred. Please try again.';
                        errorDiv.style.display = 'block';
                        errorDiv.classList.remove('hidden');
                    }
                });
            });
        }
        
        // Check if we should show error from URL parameter
        const urlParams = new URLSearchParams(window.location.search);
        const error = urlParams.get('error');
        if (error) {
            const errorDiv = document.getElementById('loginError');
            if (errorDiv) {
                errorDiv.textContent = decodeURIComponent(error);
                errorDiv.style.display = 'block';
                errorDiv.classList.remove('hidden');
                openLoginModal();
            }
        }
    }
})();

