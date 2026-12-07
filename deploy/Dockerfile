FROM nginx:1.27-alpine
ENV INLOE_API_UPSTREAM=http://api:8080
COPY deploy/default.conf.template /etc/nginx/templates/default.conf.template
COPY dist /usr/share/nginx/html
