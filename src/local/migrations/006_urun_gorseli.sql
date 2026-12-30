create table product_images (product_id uuid primary key references products(id) on delete cascade, hash text not null, data bytea not null);
