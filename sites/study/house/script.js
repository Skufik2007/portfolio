document.addEventListener('DOMContentLoaded', () => {
    // Показ/скрытие мобильного меню
    const mobileMenuButton = document.querySelector('.mobile-menu-button');
    const mobileMenu = document.querySelector('.mobile-menu');
    
    mobileMenuButton.addEventListener('click', () => {
        mobileMenu.style.display = mobileMenu.style.display === 'block' ? 'none' : 'block';
    });

    // Плавная прокрутка для ссылок с якорем
    const anchorLinks = document.querySelectorAll('a[href^="#"]');
    
    anchorLinks.forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault(); // Отменяем стандартное поведение якоря
            
            const targetId = link.getAttribute('href').substring(1); // Получаем ID секции (без #)
            const targetElement = document.getElementById(targetId);
            
            if (targetElement) {
                targetElement.scrollIntoView({
                    behavior: 'smooth',
                    block: 'start'
                });
            }
            
            // Закрываем мобильное меню, если клик был внутри него
            if (mobileMenu.style.display === 'block') {
                mobileMenu.style.display = 'none';
            }
        });
    });

    // Фильтрация номеров
    const filterButtons = document.querySelectorAll('.room-filter-btn');
    const roomTypeCards = document.querySelectorAll('.room-type-card');

    roomTypeCards.forEach(card => {
        if (card.getAttribute('data-type') === 'single') {
            card.classList.add('visible');
        } else {
            card.classList.add('hidden');
        }
    });

    const roomCardsContainer = document.querySelector('.room-cards-container');

    filterButtons.forEach(button => {
        button.addEventListener('click', () => {
            const filterType = button.getAttribute('data-type');

            // Сбрасываем активное состояние кнопок
            filterButtons.forEach(btn => {
                btn.classList.remove('active');
            });

            // Устанавливаем активный стиль для нажатой кнопки
            button.classList.add('active');

            // Фильтрация карточек с плавным эффектом
            roomTypeCards.forEach(card => {
                if (filterType === 'all' || card.getAttribute('data-type') === filterType) {
                    // Показываем карточку
                    card.classList.remove('hidden');
                    setTimeout(() => {
                        card.classList.add('visible');
                    }, 10); // Небольшая задержка для корректной анимации
                } else {
                    // Скрываем карточку
                    card.classList.remove('visible');
                    card.classList.add('hidden');
                }
            });

            // Добавляем класс для горизонтальной прокрутки трехместных номеров
            if (filterType === 'triple') {
                roomCardsContainer.classList.add('triple-layout');
            } else {
                roomCardsContainer.classList.remove('triple-layout');
            }
        });
    });

    // Устанавливаем первую кнопку как активную по умолчанию
    if (filterButtons.length > 0) {
        filterButtons[0].classList.add('active');
    }


    // Эффект 1: Плавное появление элементов при прокрутке
    const sectionsToAnimate = document.querySelectorAll('.about, .rooms, .services, .gallery, .contacts');
    
    const observerOptions = {
        threshold: 0.2,
    };

    const sectionObserver = new IntersectionObserver((entries, observer) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('fade-in');
                observer.unobserve(entry.target);
            }
        });
    }, observerOptions);

    sectionsToAnimate.forEach(section => {
        sectionObserver.observe(section);
    });

    // Эффект 2: Параллакс-эффект для изображений в карточках номеров при наведении
    const roomImages = document.querySelectorAll('.room-type-card img');

    roomImages.forEach(img => {
        // Проверяем, есть ли у изображения src
        if (img.src && img.src !== window.location.href + '#') {
            img.parentElement.parentElement.addEventListener('mousemove', (e) => {
                const rect = img.parentElement.parentElement.getBoundingClientRect();
                const x = e.clientX - rect.left - rect.width / 2;
                const y = e.clientY - rect.top - rect.height / 2;

                const tiltX = (y / rect.height) * 10;
                const tiltY = -(x / rect.width) * 10;

                img.style.transform = `perspective(1000px) rotateX(${tiltX}deg) rotateY(${tiltY}deg) scale(1.05)`;
            });

            img.parentElement.parentElement.addEventListener('mouseleave', () => {
                img.style.transform = 'perspective(1000px) rotateX(0deg) rotateY(0deg) scale(1)';
            });
        }
    });

    // Эффект 3: Анимация иконок в секции about-grid при наведении
    const aboutIcons = document.querySelectorAll('.about-grid > div > div:first-child');

    aboutIcons.forEach(icon => {
        icon.addEventListener('mouseenter', () => {
            icon.classList.add('icon-animate');
        });

        icon.addEventListener('animationend', () => {
            icon.classList.remove('icon-animate');
        });
    });

    // Эффект 4: Плавное изменение цвета кнопок "Забронировать"
    const bookButtons = document.querySelectorAll('.book-btn');

    bookButtons.forEach(button => {
        button.addEventListener('mouseenter', () => {
            button.classList.add('color-transition');
        });

        button.addEventListener('mouseleave', () => {
            button.classList.remove('color-transition');
        });
    });
});